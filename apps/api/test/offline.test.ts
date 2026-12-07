import { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, setupTenant, shutdown, uuid } from './helpers';

describe('تطبيق المندوب بدون إنترنت', () => {
  let app: INestApplication;
  let t: Awaited<ReturnType<typeof setupTenant>>;
  let product: any;
  let customer: any;

  beforeAll(async () => {
    app = await bootApp();
    t = await setupTenant(app, 'offl');
    await t.owner.patch('/settings', { enforceGeofence: false });
    product = (await t.owner.post('/products', {
      sku: 'OF1', name: 'صنف', taxCategoryId: t.gst16.id, prices: [{ priceListId: t.priceList.id, price: '2.000' }],
    })).body;
    customer = (await t.owner.post('/customers', { code: 'OC1', name: 'عميل', assignedRepId: t.repId, creditLimit: '50' })).body;
    await t.store.post('/stock/receipts', { warehouseId: t.main.id, supplierName: 's', lines: [{ productId: product.id, qty: 50, unitCost: '1.000' }] });
    await t.store.post('/stock/transfers', { type: 'load', fromWarehouseId: t.main.id, toWarehouseId: t.van.id, lines: [{ productId: product.id, qty: 20 }] });
  });
  afterAll(async () => { await shutdown(app); });

  it('حزمة البيانات فيها كل ما يحتاجه التطبيق وبدون التكلفة', async () => {
    const r = await t.rep.get('/rep/offline-bundle');
    expect(r.status).toBe(200);
    const b = r.body;
    expect(b.customers.map((c: any) => c.id)).toContain(customer.id);
    const p = b.products.find((x: any) => x.id === product.id);
    expect(Number(p.van_qty)).toBe(20);
    expect(p.avg_cost).toBeUndefined();
    expect(b.priceLists.default).toBe(t.priceList.id);
    expect(b.priceLists.items.some((i: any) => i.productId === product.id && i.price === '2.000')).toBe(true);
    expect(b.me.max_discount_pct).toBeDefined();
    expect(b.returnReasons.damage.length).toBeGreaterThan(0);
    expect((await t.acc.get('/rep/offline-bundle')).status).toBe(403);
  });

  it('الفاتورة تحتفظ بوقت إصدارها على الجهاز، والإرسال المكرر لا يكررها', async () => {
    const at = new Date(Date.now() - 3 * 3600_000).toISOString();
    const body = { clientUuid: uuid(), customerId: customer.id, paymentType: 'cash', occurredAt: at, lines: [{ productId: product.id, qty: 1 }] };
    const a = await t.rep.post('/invoices', body);
    expect(a.status).toBe(201);
    expect(new Date(a.body.issued_at).toISOString()).toBe(at);
    const b = await t.rep.post('/invoices', body);
    expect(b.body.id).toBe(a.body.id);
    expect(b.body.number).toBe(a.body.number);
  });

  it('وقت الجهاز المتقدّم يُعامل كالآن، والقديم جداً يُرفض', async () => {
    const future = await t.rep.post('/invoices', {
      clientUuid: uuid(), customerId: customer.id, paymentType: 'cash', occurredAt: new Date(Date.now() + 86400_000).toISOString(), lines: [{ productId: product.id, qty: 1 }],
    });
    expect(future.status).toBe(201);
    expect(Math.abs(new Date(future.body.issued_at).getTime() - Date.now())).toBeLessThan(60_000);
    const old = await t.rep.post('/invoices', {
      clientUuid: uuid(), customerId: customer.id, paymentType: 'cash', occurredAt: new Date(Date.now() - 8 * 86400_000).toISOString(), lines: [{ productId: product.id, qty: 1 }],
    });
    expect(old.status).toBe(422);
    expect(old.body.code).toBe('OFFLINE_TOO_OLD');
  });

  it('التحصيل والزيارة بدون بيع يحتفظان بوقتهما', async () => {
    const at = new Date(Date.now() - 2 * 3600_000).toISOString();
    const p = await t.rep.post('/payments', { clientUuid: uuid(), customerId: customer.id, method: 'cash', amount: '1', occurredAt: at });
    expect(p.status).toBe(201);
    expect(new Date(p.body.received_at).toISOString()).toBe(at);
    const v = await t.rep.post('/rep/visits', { clientUuid: uuid(), customerId: customer.id, reason: 'closed', occurredAt: at });
    expect(v.status).toBe(201);
    expect(new Date(v.body.visited_at).toISOString()).toBe(at);
  });

  it('غير المندوب لا يستطيع تحديد وقت المستند', async () => {
    const at = new Date(Date.now() - 2 * 3600_000).toISOString();
    const p = await t.acc.post('/payments', { clientUuid: uuid(), customerId: customer.id, method: 'cash', amount: '1', occurredAt: at });
    expect(p.status).toBe(201);
    expect(Math.abs(new Date(p.body.received_at).getTime() - Date.now())).toBeLessThan(60_000);
  });
});
