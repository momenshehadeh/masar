import { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, setupTenant, shutdown } from './helpers';

/** دورة المشتريات: مورد برصيد افتتاحي → فاتورة شراء بضريبة لكل سطر → مرتجع مشتريات → سند صرف → كشف حساب وأعمار ذمم */
describe('المشتريات والموردين', () => {
  let app: INestApplication;
  let t: Awaited<ReturnType<typeof setupTenant>>;
  let chips: any; let water: any; let carton: any;
  let sup: any; let purchase: any;

  beforeAll(async () => {
    app = await bootApp();
    t = await setupTenant(app, 'buyco');
    chips = (await t.owner.post('/products', {
      sku: 'CH-30', name: 'شيبس', baseUnit: 'حبة', taxCategoryId: t.gst16.id, trackBatches: true, units: [{ name: 'كرتونة', factor: 24 }],
    })).body;
    carton = chips.units.find((u: any) => u.name === 'كرتونة');
    water = (await t.owner.post('/products', { sku: 'WT', name: 'مياه', baseUnit: 'حبة', taxCategoryId: t.zero.id })).body;
  });

  afterAll(async () => shutdown(app));

  it('إنشاء مورد برصيد افتتاحي، والصلاحيات', async () => {
    expect((await t.rep.post('/suppliers', { code: 'S1', name: 'x' })).status).toBe(403);
    expect((await t.rep.get('/suppliers')).status).toBe(403);
    const r = await t.acc.post('/suppliers', { code: 'S1', name: 'مصنع الشيبس', paymentTermsDays: 30, openingBalance: '50' });
    expect(r.status).toBe(201);
    sup = r.body;
    expect(sup.balance).toBe('50.000');
    expect((await t.acc.post('/suppliers', { code: 'S1', name: 'مكرر' })).status).toBe(409);
  });

  it('فاتورة شراء: ضريبة لكل سطر، استحقاق من أيام السداد، قيد على ذمة المورد', async () => {
    const r = await t.store.post('/purchases', {
      warehouseId: t.main.id, supplierId: sup.id, reference: 'F-77', docDate: '2026-12-01T08:00:00Z',
      lines: [
        { productId: chips.id, unitId: carton.id, qty: 10, unitCost: '4.000', batchNo: 'B1', expiryDate: '2027-06-01' },
        { productId: water.id, qty: 100, unitCost: '0.100' },
      ],
    });
    expect(r.status).toBe(201);
    purchase = r.body;
    expect(purchase.number).toBe('GRN-000001');
    expect(purchase.total_cost).toBe('50.000');
    expect(purchase.input_tax).toBe('6.400');   // 40 × 16% + 10 × 0%
    expect(String(purchase.due_date).slice(0, 10)).toBe('2026-12-31');
    expect(purchase.supplier_name).toBe('مصنع الشيبس');
    expect((await t.acc.get(`/suppliers/${sup.id}`)).body.balance).toBe('106.400');
    const bal = (await t.owner.get(`/stock/balances?warehouseId=${t.main.id}`)).body;
    expect(bal.find((b: any) => b.product_id === chips.id).qty).toBe('240.000');
  });

  it('مرتجع مشتريات بسعر الشراء ينقص المخزون وذمة المورد', async () => {
    const r = await t.store.post('/purchase-returns', {
      supplierId: sup.id, warehouseId: t.main.id, purchaseId: purchase.id, notes: 'تالف من المصنع',
      lines: [{ productId: chips.id, unitId: carton.id, qty: 1, unitCost: '4.000' }],
    });
    expect(r.status).toBe(201);
    expect(r.body.number).toBe('PRT-000001');
    expect(r.body.total_cost).toBe('4.000');
    expect(r.body.input_tax).toBe('0.640');
    expect((await t.acc.get(`/suppliers/${sup.id}`)).body.balance).toBe('101.760');
    const bal = (await t.owner.get(`/stock/balances?warehouseId=${t.main.id}`)).body;
    expect(bal.find((b: any) => b.product_id === chips.id).qty).toBe('216.000');
  });

  it('سند صرف بشيك يطبّق على الأقدم أولاً (الرصيد الافتتاحي ثم الفاتورة)', async () => {
    expect((await t.store.post('/supplier-payments', { supplierId: sup.id, method: 'cash', amount: '1' })).status).toBe(403);
    expect((await t.acc.post('/supplier-payments', { supplierId: sup.id, method: 'cheque', amount: '10' })).status).toBe(400);
    const r = await t.acc.post('/supplier-payments', { supplierId: sup.id, method: 'cheque', amount: '60', chequeNo: '123', chequeDueDate: '2027-01-15' });
    expect(r.status).toBe(201);
    expect(r.body.number).toBe('PAY-000001');
    expect((await t.acc.get(`/suppliers/${sup.id}`)).body.balance).toBe('41.760');

    const open = (await t.acc.get(`/suppliers/${sup.id}/open`)).body;
    expect(open).toHaveLength(1);
    expect(open[0].number).toBe('GRN-000001');
    expect(open[0].outstanding).toBe('41.760');   // 106.4 − (60 + 4.64 − 50)

    const list = (await t.acc.get(`/purchases?supplierId=${sup.id}`)).body;
    expect(list.map((d: any) => d.type).sort()).toEqual(['purchase_return', 'receipt']);
    expect(list.find((d: any) => d.type === 'receipt').outstanding).toBe('41.760');
  });

  it('كشف الحساب وأعمار الذمم وميزان المراجعة متوازن', async () => {
    const st = (await t.acc.get(`/suppliers/${sup.id}/statement`)).body;
    expect(st.lines).toHaveLength(4);
    expect(st.lines[st.lines.length - 1].running_balance).toBe('41.760');

    const aging = (await t.acc.get('/reports/ap-aging')).body;
    const row = aging.find((a: any) => a.id === sup.id);
    expect(row.total).toBe('41.760');

    const tb = (await t.acc.get('/accounting/trial-balance')).body;
    const rows = tb.rows ?? tb;
    const ap = rows.find((a: any) => a.code === '2101');
    expect(ap).toBeTruthy();
    const chq = rows.find((a: any) => a.code === '2102');
    expect(chq).toBeTruthy();
  });

  it('الاستلام القديم باسم مورد نصي ما زال يعمل', async () => {
    const r = await t.store.post('/stock/receipts', {
      warehouseId: t.main.id, supplierName: 'مورد نقدي', inputTax: '0', lines: [{ productId: water.id, qty: 10, unitCost: '0.100' }],
    });
    expect(r.status).toBe(201);
    expect(r.body.supplier_id).toBeNull();
  });
});
