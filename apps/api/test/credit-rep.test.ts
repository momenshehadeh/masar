import { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, bootApp, setupTenant, shutdown, uuid } from './helpers';

/** مندوب الذمم: طلبيات آجلة من المستودع، موافقة المدير عند تجاوز سقف الدين، والتحصيل */
describe('مندوب الذمم', () => {
  let app: INestApplication;
  let t: Awaited<ReturnType<typeof setupTenant>>;
  let credit: Api; let creditId: string;
  let juice: any; let cust: any; let cashCust: any;
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const mainQty = async (pid: string) => (await t.owner.get(`/stock/balances?warehouseId=${t.main.id}`)).body
    .filter((b: any) => b.product_id === pid).reduce((s: number, b: any) => s + Number(b.qty), 0);

  beforeAll(async () => {
    app = await bootApp();
    t = await setupTenant(app, 'creditco');
    creditId = (await t.owner.post('/users', { username: 'crep', fullName: 'مندوب ذمم', password: 'password-123', role: 'rep', repType: 'credit' })).body.id;
    credit = await new Api(app).as('creditco', 'crep', 'password-123');
    juice = (await t.owner.post('/products', {
      sku: 'J1', name: 'عصير', baseUnit: 'حبة', taxCategoryId: t.zero.id, prices: [{ priceListId: t.priceList.id, unitName: 'حبة', price: '1.000' }],
    })).body;
    await t.store.post('/stock/receipts', { warehouseId: t.main.id, supplierName: 'مورد', lines: [{ productId: juice.id, qty: 500, unitCost: '0.600' }] });
    cust = (await t.owner.post('/customers', { code: 'C1', name: 'سوبرماركت', assignedRepId: creditId, creditLimit: '100', paymentTermsDays: 30 })).body;
    cashCust = (await t.owner.post('/customers', { code: 'C2', name: 'كشك', assignedRepId: creditId, creditLimit: '0' })).body;
  });

  afterAll(async () => shutdown(app));

  it('نوع المندوب يظهر بقائمة المستخدمين وبيانات التطبيق', async () => {
    const users = (await t.owner.get('/users')).body;
    expect(users.find((u: any) => u.id === creditId).rep_type).toBe('credit');
    expect(users.find((u: any) => u.id === t.repId).rep_type).toBe('van');
    const b = (await credit.get('/rep/offline-bundle')).body;
    expect(b.me.rep_type).toBe('credit');
    expect(b.van).toBeNull();
  });

  it('طلبية ضمن السقف تصير مفتوحة وتنفذ من المستودع بفاتورة آجلة', async () => {
    const o = await credit.post('/orders', { clientUuid: uuid(), customerId: cust.id, deliveryDate: tomorrow, lines: [{ productId: juice.id, qty: 60 }] });
    expect(o.status).toBe(201);
    expect(o.body.status).toBe('open');
    expect(o.body.fulfill_from).toBe('warehouse');
    // ما بتظهر بتجهيز تحميل السيارات
    expect((await t.store.get('/orders/loading')).body.length).toBe(0);
    // المندوب ما بقدر يحوّلها لفاتورة من سيارة
    expect((await credit.post('/invoices', { clientUuid: uuid(), customerId: cust.id, paymentType: 'credit', orderId: o.body.id, lines: [{ productId: juice.id, qty: 60 }] })).status).toBeGreaterThanOrEqual(400);

    const before = await mainQty(juice.id);
    const lineUnit = o.body.lines[0].unit_id;
    // المستودع جهّز 50 بس من 60
    const f = await t.store.post(`/orders/${o.body.id}/fulfill`, { lines: [{ productId: juice.id, unitId: lineUnit, qty: 50 }] });
    expect(f.status).toBe(201);
    expect(f.body.order.status).toBe('fulfilled');
    expect(f.body.invoice.payment_type).toBe('credit');
    expect(f.body.invoice.rep_id).toBe(creditId);
    expect(f.body.invoice.total).toBe('50.000');
    expect(await mainQty(juice.id)).toBe(before - 50);
    // ما بتتنفذ مرتين
    expect((await t.store.post(`/orders/${o.body.id}/fulfill`, {})).status).toBe(409);
    // المندوب ما بنفّذ
    const o2 = await credit.post('/orders', { clientUuid: uuid(), customerId: cust.id, deliveryDate: tomorrow, lines: [{ productId: juice.id, qty: 1 }] });
    expect((await credit.post(`/orders/${o2.body.id}/fulfill`, {})).status).toBe(403);
    expect((await credit.post(`/orders/${o2.body.id}/cancel`, { reason: 'تجربة إلغاء' })).status).toBe(201);
  });

  it('تجاوز السقف ينتظر موافقة المدير، والرفض إلغاء', async () => {
    // الرصيد 50 + 60 > 100
    const o = await credit.post('/orders', { clientUuid: uuid(), customerId: cust.id, deliveryDate: tomorrow, lines: [{ productId: juice.id, qty: 60 }] });
    expect(o.body.status).toBe('pending_approval');
    expect(o.body.approval_reason).toContain('تجاوز سقف الدين');
    expect((await t.store.post(`/orders/${o.body.id}/fulfill`, {})).status).toBe(409);
    expect((await credit.post(`/orders/${o.body.id}/approve`, {})).status).toBe(403);
    expect((await t.store.post(`/orders/${o.body.id}/approve`, {})).status).toBe(403);
    const a = await t.sup.post(`/orders/${o.body.id}/approve`, { note: 'زبون ممتاز' });
    expect(a.status).toBe(201);
    expect(a.body.status).toBe('open');
    expect(a.body.approved_by_name).toBeTruthy();
    expect((await t.sup.post(`/orders/${o.body.id}/approve`, {})).status).toBe(409);
    expect((await t.acc.post(`/orders/${o.body.id}/fulfill`, {})).status).toBe(201);

    // عميل نقدي (بدون سقف): أي طلبية آجلة تنتظر الموافقة، والمدير يرفضها
    const c = await credit.post('/orders', { clientUuid: uuid(), customerId: cashCust.id, deliveryDate: tomorrow, lines: [{ productId: juice.id, qty: 5 }] });
    expect(c.body.status).toBe('pending_approval');
    const pending = (await t.sup.get('/orders?status=pending_approval')).body;
    expect(pending.map((x: any) => x.id)).toContain(c.body.id);
    expect((await t.sup.post(`/orders/${c.body.id}/cancel`, { reason: 'العميل نقدي' })).body.status).toBe('cancelled');
  });

  it('مندوب الذمم بيحصّل كاش وشيك، والكاش بيتسوّى معه', async () => {
    const cash = await credit.post('/payments', { clientUuid: uuid(), customerId: cust.id, method: 'cash', amount: '30.000' });
    expect(cash.status).toBe(201);
    const chq = await credit.post('/payments', { clientUuid: uuid(), customerId: cust.id, method: 'cheque', amount: '20.000', chequeNo: '555', chequeDueDate: tomorrow, bankName: 'بنك' });
    expect(chq.status).toBe(201);
    const b = (await credit.get('/rep/offline-bundle')).body;
    expect(b.cashOnHand).toBe('30.000');
    expect(b.customers.find((x: any) => x.id === cust.id).balance).toBe('60.000'); // 50 + 60 − 30 − 20
    const s = await t.acc.post('/settlements', { repId: creditId, countedCash: '30.000' });
    expect(s.status).toBe(201);
  });
});
