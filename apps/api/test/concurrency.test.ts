import { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, setupTenant, shutdown, uuid } from './helpers';

/** مندوبان وتحميل وبيع متزامن على نفس المخزون: لا مخزون سالب ولا ترقيم مكرر */
describe('التزامن', () => {
  let app: INestApplication;
  let t: Awaited<ReturnType<typeof setupTenant>>;
  let product: any; let customer: any;

  beforeAll(async () => {
    app = await bootApp();
    t = await setupTenant(app, 'conc');
    await t.owner.patch('/settings', { enforceGeofence: false });
    product = (await t.owner.post('/products', {
      sku: 'P1', name: 'صنف', taxCategoryId: t.gst16.id, prices: [{ priceListId: t.priceList.id, price: '1.000' }],
    })).body;
    customer = (await t.owner.post('/customers', { code: 'C1', name: 'عميل', assignedRepId: t.repId })).body;
    await t.store.post('/stock/receipts', { warehouseId: t.main.id, supplierName: 's', lines: [{ productId: product.id, qty: 100, unitCost: '0.500' }] });
    await t.store.post('/stock/transfers', { type: 'load', fromWarehouseId: t.main.id, toWarehouseId: t.van.id, lines: [{ productId: product.id, qty: 25 }] });
  });

  afterAll(async () => shutdown(app));

  it('20 فاتورة متزامنة × 2 حبة على سيارة فيها 25 حبة → 12 تنجح فقط', async () => {
    const results = await Promise.all(Array.from({ length: 20 }, () =>
      t.rep.post('/invoices', { clientUuid: uuid(), customerId: customer.id, paymentType: 'cash', lines: [{ productId: product.id, qty: 2 }] })));
    const ok = results.filter((r) => r.status === 201);
    const insufficient = results.filter((r) => r.body.code === 'STOCK_INSUFFICIENT');
    expect(ok.length).toBe(12);
    expect(insufficient.length).toBe(8);
    const numbers = new Set(ok.map((r) => r.body.number));
    expect(numbers.size).toBe(12);
    const van = (await t.rep.get('/stock/balances')).body;
    expect(van[0].qty).toBe('1.000');
    expect((await t.acc.get('/accounting/trial-balance')).body.balanced).toBe(true);
  });

  it('نفس الفاتورة تُرسل 5 مرات بالتوازي (إعادة مزامنة) → فاتورة واحدة', async () => {
    await t.store.post('/stock/transfers', { type: 'load', fromWarehouseId: t.main.id, toWarehouseId: t.van.id, lines: [{ productId: product.id, qty: 10 }] });
    const body = { clientUuid: uuid(), customerId: customer.id, paymentType: 'cash', lines: [{ productId: product.id, qty: 1 }] };
    const results = await Promise.all(Array.from({ length: 5 }, () => t.rep.post('/invoices', body)));
    const created = results.filter((r) => r.status === 201);
    expect(new Set(created.map((r) => r.body.id)).size).toBe(1);
    // الطلبات التي تصادمت على نفس المعرّف تعيد 409 ويمكن للتطبيق إعادة المحاولة فيحصل على نفس الفاتورة
    for (const r of results) expect([201, 409]).toContain(r.status);
    const again = await t.rep.post('/invoices', body);
    expect(again.body.id).toBe(created[0].body.id);
  });
});
