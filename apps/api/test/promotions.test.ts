import { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, setupTenant, shutdown, uuid } from './helpers';

/** العروض (خصم وبونص) والطلبيات المسبقة */
describe('العروض والطلبيات', () => {
  let app: INestApplication;
  let t: Awaited<ReturnType<typeof setupTenant>>;
  let juice: any; let water: any; let cust: any;
  const AT = { lat: 31.9539, lng: 35.9106 };
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const nextWeek = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const vanQty = async (id: string) => (await t.rep.get('/rep/offline-bundle')).body.products.find((p: any) => p.id === id).van_qty;

  beforeAll(async () => {
    app = await bootApp();
    t = await setupTenant(app, 'promoco');
    juice = (await t.owner.post('/products', {
      sku: 'J1', name: 'عصير', category: 'مشروبات', baseUnit: 'حبة', taxCategoryId: t.zero.id, prices: [{ priceListId: t.priceList.id, unitName: 'حبة', price: '1.000' }],
    })).body;
    water = (await t.owner.post('/products', {
      sku: 'W1', name: 'مياه', category: 'مياه', baseUnit: 'حبة', taxCategoryId: t.zero.id, prices: [{ priceListId: t.priceList.id, unitName: 'حبة', price: '0.500' }],
    })).body;
    await t.store.post('/stock/receipts', { warehouseId: t.main.id, supplierName: 'مورد', lines: [{ productId: juice.id, qty: 200, unitCost: '0.600' }, { productId: water.id, qty: 200, unitCost: '0.200' }] });
    await t.store.post('/stock/transfers', { type: 'load', fromWarehouseId: t.main.id, toWarehouseId: t.van.id, lines: [{ productId: juice.id, qty: 100 }, { productId: water.id, qty: 100 }] });
    cust = (await t.owner.post('/customers', { code: 'C1', name: 'بقالة', ...AT, assignedRepId: t.repId, creditLimit: '1000', visitDays: [0, 1, 2, 3, 4, 5, 6] })).body;
  });

  afterAll(async () => shutdown(app));

  it('إنشاء العروض والصلاحيات', async () => {
    expect((await t.rep.post('/promotions', { name: 'x', kind: 'discount', discountPct: 5, startsOn: today, endsOn: today })).status).toBe(403);
    const bad = await t.owner.post('/promotions', { name: 'بونص بدون كمية', kind: 'bonus', productId: water.id, startsOn: today, endsOn: today });
    expect(bad.status).toBe(400);
    expect((await t.owner.post('/promotions', { name: 'خصم المشروبات', kind: 'discount', category: 'مشروبات', minQty: 10, discountPct: 10, startsOn: today, endsOn: nextWeek })).status).toBe(201);
    expect((await t.owner.post('/promotions', { name: 'خصم أقل', kind: 'discount', productId: juice.id, discountPct: 3, startsOn: today, endsOn: nextWeek })).status).toBe(201);
    expect((await t.owner.post('/promotions', { name: 'عرض منتهي', kind: 'discount', productId: water.id, discountPct: 50, startsOn: yesterday, endsOn: yesterday })).status).toBe(201);
    expect((await t.owner.post('/promotions', { name: '10 + 1 مياه', kind: 'bonus', productId: water.id, minQty: 10, bonusQty: 1, startsOn: today, endsOn: nextWeek })).status).toBe(201);
    const b = (await t.rep.get('/rep/offline-bundle')).body;
    expect(b.promotions.length).toBe(4);
  });

  it('الفاتورة تطبّق أعلى خصم مع خصم المندوب، والبونص من السيارة', async () => {
    const r = await t.rep.post('/invoices', {
      clientUuid: uuid(), customerId: cust.id, paymentType: 'cash', ...AT,
      lines: [{ productId: juice.id, qty: 20, discountPct: 5 }, { productId: water.id, qty: 25 }],
    });
    expect(r.status).toBe(201);
    const [j, w, bonus] = r.body.lines;
    expect(j.discount_pct).toBe('15.00');           // 10% عرض + 5% مندوب
    expect(j.promo_discount_pct).toBe('10.00');
    expect(j.net).toBe('17.000');
    expect(w.discount_pct).toBe('0.00');             // العرض المنتهي ما انطبق
    expect(bonus.is_bonus).toBe(true);
    expect(bonus.product_id).toBe(water.id);
    expect(bonus.qty).toBe('2.000');
    expect(bonus.total).toBe('0.000');
    expect(r.body.total).toBe('29.500');             // 17 + 12.5
    expect(r.body.cost_total).toBeUndefined();       // المندوب ما بشوف التكلفة
    expect(await vanQty(water.id)).toBe('73.000');   // 100 − 25 − 2 بونص
    // كمية أقل من حد العرض: الخصم الأقل (3%) على الصنف نفسه
    const r2 = await t.rep.post('/invoices', { clientUuid: uuid(), customerId: cust.id, paymentType: 'cash', ...AT, lines: [{ productId: juice.id, qty: 5 }] });
    expect(r2.body.lines[0].discount_pct).toBe('3.00');
    // خصم المندوب فوق صلاحيته ما زال مرفوض
    expect((await t.rep.post('/invoices', { clientUuid: uuid(), customerId: cust.id, paymentType: 'cash', ...AT, lines: [{ productId: juice.id, qty: 20, discountPct: 6 }] })).status).toBe(403);
  });

  it('البونص بحدود المتوفر بالسيارة', async () => {
    const r = await t.rep.post('/invoices', { clientUuid: uuid(), customerId: cust.id, paymentType: 'cash', ...AT, lines: [{ productId: water.id, qty: 70 }] });
    expect(r.status).toBe(201);
    expect(r.body.lines[1].qty).toBe('3.000'); // استحق 7، المتوفر 3
    expect(await vanQty(water.id)).toBe('0.000');
    const list = (await t.owner.get('/promotions?status=all')).body;
    const bonusPromo = list.find((p: any) => p.kind === 'bonus');
    expect(Number(bonusPromo.invoices)).toBe(2);
    expect(bonusPromo.cost).toBe('2.500');      // 5 حبات × 0.500
    const disc = list.find((p: any) => p.name === 'خصم المشروبات');
    expect(disc.cost).toBe('2.000');            // 10% من 20
    const trial = (await t.acc.get('/accounting/trial-balance')).body;
    expect(trial.totals.debit).toBe(trial.totals.credit);
  });

  it('الطلبية المسبقة: تسجيل، تجهيز التحميل، تنفيذ بفاتورة، إلغاء', async () => {
    const cu = uuid();
    const o = await t.rep.post('/orders', { clientUuid: cu, customerId: cust.id, deliveryDate: today, lines: [{ productId: juice.id, qty: 30 }, { productId: water.id, qty: 12 }] });
    expect(o.status).toBe(201);
    expect(o.body.number).toBe('SO-000001');
    expect(o.body.est_total).toBe('36.000');
    expect((await t.rep.post('/orders', { clientUuid: cu, customerId: cust.id, deliveryDate: today, lines: [{ productId: juice.id, qty: 1 }] })).body.id).toBe(o.body.id);
    expect((await t.rep2.get(`/orders/${o.body.id}`)).status).toBe(403);
    expect((await t.rep.get('/orders/loading')).status).toBe(403);
    const load = (await t.store.get('/orders/loading')).body;
    const lw = load.find((x: any) => x.product_id === water.id);
    expect(lw.ordered).toBe('12.000');
    expect(lw.in_van).toBe('0.000');
    expect((await t.rep.get('/rep/offline-bundle')).body.orders.length).toBe(1);

    const inv = await t.rep.post('/invoices', { clientUuid: uuid(), customerId: cust.id, paymentType: 'credit', orderId: o.body.id, ...AT, lines: [{ productId: juice.id, qty: 30 }] });
    expect(inv.status).toBe(201);
    const done = (await t.owner.get(`/orders/${o.body.id}`)).body;
    expect(done.status).toBe('fulfilled');
    expect(done.invoice_id).toBe(inv.body.id);
    const again = await t.rep.post('/invoices', { clientUuid: uuid(), customerId: cust.id, paymentType: 'cash', orderId: o.body.id, ...AT, lines: [{ productId: juice.id, qty: 1 }] });
    expect(again.status).toBe(409);

    const o2 = (await t.rep.post('/orders', { clientUuid: uuid(), customerId: cust.id, deliveryDate: nextWeek, lines: [{ productId: juice.id, qty: 5 }] })).body;
    expect((await t.sup.post(`/orders/${o2.id}/cancel`, { reason: 'العميل لغى' })).body.status).toBe('cancelled');
    expect((await t.sup.post(`/orders/${o2.id}/cancel`, { reason: 'مرة ثانية' })).status).toBe(409);
    expect((await t.rep.get('/rep/offline-bundle')).body.orders.length).toBe(0);
  });
});
