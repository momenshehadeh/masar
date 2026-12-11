import { INestApplication } from '@nestjs/common';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, bootApp, setupTenant, shutdown, uuid } from './helpers';

/**
 * الدورة الكاملة للمرحلة الأولى على شركة حقيقية في قاعدة بيانات اختبار:
 * استلام → تحميل → بيع نقدي وآجل → تحصيل → مرتجع → تالف → تسوية الكاش → التقارير والقيود.
 */
describe('الدورة الكاملة: كاش فان', () => {
  let app: INestApplication;
  let t: Awaited<ReturnType<typeof setupTenant>>;
  let chips: any; let water: any; let carton: any;
  let c1: any; let c2: any;
  const AT_C1 = { lat: 31.95390, lng: 35.91060 };
  const AT_C2 = { lat: 31.99000, lng: 35.86000 };
  let cashInvoice: any; let creditInvoice: any;

  beforeAll(async () => {
    app = await bootApp();
    t = await setupTenant(app, 'acme');

    const p1 = await t.owner.post('/products', {
      sku: 'CH-30', name: 'شيبس بطاطا ملح 30غ', category: 'سناكات', baseUnit: 'حبة', taxCategoryId: t.gst16.id, trackBatches: true,
      units: [{ name: 'كرتونة', factor: 24 }],
      prices: [{ priceListId: t.priceList.id, unitName: 'حبة', price: '0.250' }, { priceListId: t.priceList.id, unitName: 'كرتونة', price: '5.500' }],
    });
    expect(p1.status).toBe(201);
    chips = p1.body;
    carton = chips.units.find((u: any) => u.name === 'كرتونة');
    const p2 = await t.owner.post('/products', {
      sku: 'WT-500', name: 'مياه 500مل', category: 'مشروبات', baseUnit: 'حبة', taxCategoryId: t.zero.id,
      units: [{ name: 'شدّة', factor: 6 }], prices: [{ priceListId: t.priceList.id, unitName: 'حبة', price: '0.200' }],
    });
    water = p2.body;

    c1 = (await t.owner.post('/customers', { code: 'C001', name: 'بقالة النور', ...AT_C1, assignedRepId: t.repId, visitDays: [0, 1, 2, 3, 4, 5, 6] })).body;
    c2 = (await t.owner.post('/customers', { code: 'C002', name: 'سوبرماركت الريم', ...AT_C2, assignedRepId: t.repId, creditLimit: '100', paymentTermsDays: 30 })).body;
    expect(c1.id).toBeTruthy();
  });

  afterAll(async () => shutdown(app));

  it('استلام بضاعة بدفعتين وتكلفة متوسط مرجّح', async () => {
    const forbidden = await t.rep.post('/stock/receipts', { warehouseId: t.main.id, supplierName: 'x', lines: [] });
    expect(forbidden.status).toBe(403);

    const r = await t.store.post('/stock/receipts', {
      warehouseId: t.main.id, supplierName: 'مصنع الشيبس', inputTax: '10.080',
      lines: [
        { productId: chips.id, unitId: carton.id, qty: 10, unitCost: '4.000', batchNo: 'B1', expiryDate: '2027-01-01' },
        { productId: chips.id, unitId: carton.id, qty: 5, unitCost: '4.600', batchNo: 'B2', expiryDate: '2026-12-15' },
        { productId: water.id, unitId: water.units.find((u: any) => u.name === 'شدّة').id, qty: 50, unitCost: '1.000' },
      ],
    });
    expect(r.status).toBe(201);
    expect(r.body.number).toBe('GRN-000001');
    expect(r.body.total_cost).toBe('113.000');

    const missingBatch = await t.store.post('/stock/receipts', {
      warehouseId: t.main.id, supplierName: 'x', lines: [{ productId: chips.id, qty: 1, unitCost: '1' }],
    });
    expect(missingBatch.body.code).toBe('BATCH_REQUIRED');

    const p = (await t.owner.get(`/products/${chips.id}`)).body;
    expect(p.avg_cost).toBe('0.175000');
    expect(p.valued_qty).toBe('360.000');
  });

  it('تحميل السيارة يصرف الأقرب انتهاءً أولاً (FEFO)', async () => {
    const r = await t.store.post('/stock/transfers', {
      type: 'load', fromWarehouseId: t.main.id, toWarehouseId: t.van.id,
      lines: [{ productId: chips.id, unitId: carton.id, qty: 6 }, { productId: water.id, qty: 120 }],
    });
    expect(r.status).toBe(201);
    const van = (await t.store.get(`/stock/balances?warehouseId=${t.van.id}`)).body;
    const ch = van.find((x: any) => x.product_id === chips.id);
    expect(ch.qty).toBe('144.000');
    const b2 = ch.batches.find((b: any) => b.batchNo === 'B2');
    const b1 = ch.batches.find((b: any) => b.batchNo === 'B1');
    expect(b2.qty).toBe('120.000'); // الدفعة B2 تنتهي أولاً فخرجت كاملة
    expect(b1.qty).toBe('24.000');

    const wrong = await t.store.post('/stock/transfers', { type: 'load', fromWarehouseId: t.van.id, toWarehouseId: t.main.id, lines: [{ productId: water.id, qty: 1 }] });
    expect(wrong.body.code).toBe('WAREHOUSE_TYPE');
  });

  it('المندوب يرى سيارته وأسعار العميل', async () => {
    const cat = (await t.rep.get(`/rep/catalog?customerId=${c1.id}`)).body;
    const ch = cat.find((x: any) => x.id === chips.id);
    expect(ch.van_qty).toBe('144.000');
    expect(ch.units.find((u: any) => u.name === 'كرتونة').price).toBe('5.500');
    const today = (await t.rep.get(`/rep/today?lat=${AT_C1.lat}&lng=${AT_C1.lng}`)).body;
    expect(today.van.id).toBe(t.van.id);
    expect(today.route.map((c: any) => c.id)).toContain(c1.id);
  });

  it('فاتورة نقدية: تسعير، ضريبة، مخزون، قيد، وموقع', async () => {
    const body = {
      clientUuid: uuid(), customerId: c1.id, paymentType: 'cash', ...AT_C1,
      lines: [{ productId: chips.id, unitId: carton.id, qty: 2 }, { productId: water.id, qty: 10 }],
    };
    const far = await t.rep.post('/invoices', { ...body, lat: 32.0, lng: 36.0 });
    expect(far.status).toBe(403);
    expect(far.body.code).toBe('OUTSIDE_GEOFENCE');
    const noLoc = await t.rep.post('/invoices', { ...body, lat: null, lng: null });
    expect(noLoc.body.code).toBe('LOCATION_REQUIRED');
    const bigDiscount = await t.rep.post('/invoices', { ...body, lines: [{ productId: chips.id, unitId: carton.id, qty: 1, discountPct: 10 }] });
    expect(bigDiscount.body.code).toBe('DISCOUNT_NOT_ALLOWED');
    const notOwner = await t.owner.post('/invoices', body);
    expect(notOwner.status).toBe(403);

    const r = await t.rep.post('/invoices', body);
    expect(r.status).toBe(201);
    cashInvoice = r.body;
    expect(cashInvoice.number).toBe('INV-000001');
    expect(cashInvoice.net_total).toBe('13.000');
    expect(cashInvoice.tax_total).toBe('1.760');
    expect(cashInvoice.total).toBe('14.760');
    expect(cashInvoice.cost_total).toBeUndefined(); // التكلفة لا تظهر للمندوب
    expect(cashInvoice.lines[0].unit_cost).toBeUndefined();
    expect((await t.owner.get(`/invoices/${cashInvoice.id}`)).body.cost_total).toBe('10.067'); // 48 × 0.175 + 10 × 0.166667
    expect(cashInvoice.einvoice_status).toBe('pending');
    expect(cashInvoice.lines[1].tax_category_code).toBe('ZERO');

    // نفس المعرّف من التطبيق (إعادة مزامنة) لا ينشئ فاتورة ثانية
    const again = await t.rep.post('/invoices', body);
    expect(again.body.id).toBe(cashInvoice.id);
    expect((await t.owner.get('/invoices')).body.length).toBe(1);

    const van = (await t.rep.get('/stock/balances')).body;
    expect(van.find((x: any) => x.product_id === chips.id).qty).toBe('96.000');
  });

  it('الكمية غير الكافية في السيارة تُرفض', async () => {
    const r = await t.rep.post('/invoices', { clientUuid: uuid(), customerId: c1.id, paymentType: 'cash', ...AT_C1, lines: [{ productId: chips.id, unitId: carton.id, qty: 100 }] });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('STOCK_INSUFFICIENT');
  });

  it('البيع الآجل يحترم الحد الائتماني', async () => {
    const noCredit = await t.rep.post('/invoices', { clientUuid: uuid(), customerId: c1.id, paymentType: 'credit', ...AT_C1, lines: [{ productId: water.id, qty: 1 }] });
    expect(noCredit.body.code).toBe('CREDIT_NOT_ALLOWED');

    const r = await t.rep.post('/invoices', { clientUuid: uuid(), customerId: c2.id, paymentType: 'credit', ...AT_C2, lines: [{ productId: chips.id, unitId: carton.id, qty: 1 }] });
    expect(r.status).toBe(201);
    creditInvoice = r.body;
    expect(creditInvoice.total).toBe('6.380');
    expect(creditInvoice.outstanding).toBe('6.380');

    await t.owner.patch(`/customers/${c2.id}`, { creditLimit: '10' });
    const over = await t.rep.post('/invoices', { clientUuid: uuid(), customerId: c2.id, paymentType: 'credit', ...AT_C2, lines: [{ productId: chips.id, unitId: carton.id, qty: 1 }] });
    expect(over.body.code).toBe('CREDIT_LIMIT');
    expect(over.body.details.available).toBe('3.620');
    await t.owner.patch(`/customers/${c2.id}`, { creditLimit: '100' });
  });

  it('عزل المندوبين: لا يرى فواتير غيره ولا يبيع لعملائه', async () => {
    expect((await t.rep2.get(`/invoices/${cashInvoice.id}`)).status).toBe(403);
    expect((await t.rep2.get('/invoices')).body.length).toBe(0);
    const r = await t.rep2.post('/invoices', { clientUuid: uuid(), customerId: c1.id, paymentType: 'cash', ...AT_C1, lines: [{ productId: water.id, qty: 1 }] });
    expect(r.status).toBe(403);
  });

  it('سند قبض يُوزَّع تلقائياً على الفاتورة الآجلة', async () => {
    const r = await t.rep.post('/payments', { clientUuid: uuid(), customerId: c2.id, method: 'cash', amount: '5' });
    expect(r.status).toBe(201);
    expect(r.body.allocations[0].invoice_id).toBe(creditInvoice.id);
    expect((await t.owner.get(`/invoices/${creditInvoice.id}`)).body.outstanding).toBe('1.380');
    const cheque = await t.rep.post('/payments', { clientUuid: uuid(), customerId: c2.id, method: 'cheque', amount: '1' });
    expect(cheque.body.code).toBe('CHEQUE_DETAILS');
  });

  it('مرتجع: معلّق ← اعتماد المشرف ← إشعار دائن ورجوع للمخزون', async () => {
    const body = {
      clientUuid: uuid(), kind: 'return', customerId: c2.id, originalInvoiceId: creditInvoice.id, ...AT_C2,
      lines: [{ productId: chips.id, unitId: carton.id, qty: 1, reasonCode: 'overstock' }],
    };
    const r = await t.rep.post('/returns', body);
    expect(r.status).toBe(201);
    expect(r.body.status).toBe('pending');
    expect(r.body.total).toBe('6.380');

    const tooMuch = await t.rep.post('/returns', { ...body, clientUuid: uuid() });
    expect(tooMuch.body.code).toBe('RETURN_EXCEEDS_SOLD');

    expect((await t.rep.post(`/returns/${r.body.id}/approve`, {})).status).toBe(403);
    const ok = await t.sup.post(`/returns/${r.body.id}/approve`, { note: 'تم الفحص' });
    expect(ok.status).toBe(201);
    expect(ok.body.status).toBe('approved');
    expect(ok.body.credit_note_number).toBe('CN-000001');
    expect((await t.sup.post(`/returns/${r.body.id}/approve`, {})).body.code).toBe('ALREADY_DECIDED');

    const van = (await t.rep.get('/stock/balances')).body;
    expect(van.find((x: any) => x.product_id === chips.id).qty).toBe('96.000'); // 96 − 24 (آجل) + 24 (مرتجع)
    const cust = (await t.owner.get(`/customers/${c2.id}`)).body;
    expect(cust.balance).toBe('-5.000'); // 6.380 − 5.000 − 6.380
  });

  it('تالف: صورة إلزامية، يذهب لمستودع التوالف، واسترداد نقدي', async () => {
    const body = {
      clientUuid: uuid(), kind: 'damage', customerId: c1.id, refundMethod: 'cash', ...AT_C1,
      lines: [{ productId: water.id, qty: 2, reasonCode: 'expired' }],
    };
    expect((await t.rep.post('/returns', body)).body.code).toBe('PHOTO_REQUIRED');
    const r = await t.rep.post('/returns', { ...body, lines: [{ ...body.lines[0], photoUrl: '/uploads/x.jpg' }] });
    expect(r.body.status).toBe('pending');
    const rej = await t.sup.post(`/returns/${r.body.id}/reject`, {});
    expect(rej.body.code).toBe('NOTE_REQUIRED');
    await t.sup.post(`/returns/${r.body.id}/approve`, {});
    const dmg = (await t.owner.get(`/stock/balances?warehouseId=${t.damaged.id}`)).body;
    expect(dmg.find((x: any) => x.product_id === water.id).qty).toBe('2.000');
  });

  it('تسوية الكاش: المتوقع والعجز مع ملاحظة إلزامية', async () => {
    const pre = (await t.acc.get(`/settlements/preview/${t.repId}`)).body;
    expect(pre.expectedCash).toBe('19.360'); // 14.760 + 5.000 − 0.400
    const noNote = await t.acc.post('/settlements', { repId: t.repId, countedCash: '19.000' });
    expect(noNote.body.code).toBe('NOTE_REQUIRED');
    const s = await t.acc.post('/settlements', { repId: t.repId, countedCash: '19.000', notes: 'نقص فراطة' });
    expect(s.status).toBe(201);
    expect(s.body.difference).toBe('-0.360');
    expect((await t.acc.get(`/settlements/preview/${t.repId}`)).body.expectedCash).toBe('0.000');
  });

  it('تفريغ السيارة ومطابقتها', async () => {
    const r = await t.store.post('/stock/transfers', { type: 'unload', fromWarehouseId: t.van.id, toWarehouseId: t.main.id, lines: [{ productId: water.id, qty: 100 }] });
    expect(r.status).toBe(201);
    const rec = (await t.sup.get(`/reports/van-reconciliation?warehouseId=${t.van.id}`)).body;
    for (const row of rec.rows) {
      const calc = Number(row.opening) + Number(row.loaded) - Number(row.sold) + Number(row.returned) - Number(row.unloaded) + Number(row.other);
      expect(calc.toFixed(3)).toBe(Number(row.closing).toFixed(3));
    }
    const w = rec.rows.find((x: any) => x.sku === 'WT-500');
    expect([w.loaded, w.sold, w.unloaded, w.closing]).toEqual(['120.000', '10.000', '100.000', '10.000']);
  });

  it('إتلاف داخلي من المستودع يسجّل خسارة', async () => {
    const r = await t.store.post('/stock/transfers', { type: 'damage_writeoff', fromWarehouseId: t.main.id, notes: 'كرتونة مبلولة', lines: [{ productId: chips.id, qty: 4 }] });
    expect(r.status).toBe(201);
    expect(r.body.total_cost).toBe('0.700'); // 4 × 0.175
  });

  it('الحسابات: ميزان متوازن، والأرباح تطابق التقارير', async () => {
    const tb = (await t.acc.get('/accounting/trial-balance')).body;
    expect(tb.balanced).toBe(true);
    const bal = (key: string) => {
      const row = tb.rows.find((r: any) => r.code === key);
      return row ? Number(row.debit) - Number(row.credit) : 0;
    };
    expect(bal('2201').toFixed(3)).toBe('-1.760'); // ضريبة المخرجات: 1.760 + 0.880 − 0.880
    expect(bal('1201').toFixed(3)).toBe('-5.000'); // ذمم العملاء

    const is = (await t.acc.get('/accounting/income-statement')).body;
    const products = (await t.sup.get('/reports/products')).body;
    const productProfit = products.reduce((a: number, p: any) => a + Number(p.profit), 0);
    const damageFromMarket = products.reduce((a: number, p: any) => a + Number(p.damage_loss), 0);
    const marketDamageExpense = Number(is.expenses.find((e: any) => e.code === '5201').amount) - 0.7; // ناقص الإتلاف الداخلي
    expect(marketDamageExpense.toFixed(3)).toBe(damageFromMarket.toFixed(3));
    expect(productProfit.toFixed(3)).toBe((Number(is.grossProfit) - marketDamageExpense).toFixed(3));
    expect(is.netProfit).toBe((Number(is.grossProfit) - 0.7 - 0.36 - marketDamageExpense).toFixed(3));

    const bs = (await t.acc.get('/accounting/balance-sheet')).body;
    expect(bs.balanced).toBe(true);

    // قيمة المخزون في الدفاتر = الكمية المقيّمة × المتوسط (فرق تقريب أقل من فلس لكل حركة)
    const inv = bal('1301');
    const stockValue = (await t.owner.get('/stock/balances')).body
      .filter((x: any) => x.warehouse_id !== t.damaged.id).reduce((a: number, x: any) => a + Number(x.value), 0);
    expect(Math.abs(inv - stockValue)).toBeLessThan(0.01);

    const tax = (await t.acc.get('/accounting/tax-report')).body;
    expect(tax.outputTax).toBe('1.760');
    expect(tax.netPayable).toBe('-8.320'); // 1.760 − 10.080 مدخلات
  });

  it('الفوترة الإلكترونية: الطابور يرسل الفواتير والإشعارات الدائنة', async () => {
    const r = await t.acc.post('/einvoice/process');
    expect(r.body).toEqual({ sent: 4, failed: 0, provider: 'mock' }); // فاتورتان + إشعاران دائنان
    const inv = (await t.owner.get(`/invoices/${cashInvoice.id}`)).body;
    expect(inv.einvoice_status).toBe('accepted');
    expect(inv.einvoice_qr).toBeTruthy();
  });

  it('لوحة التحكم والتقارير ترجع بيانات', async () => {
    const d = (await t.owner.get('/reports/dashboard')).body;
    expect(d.today.invoices).toBe('2');
    expect(d.topProfit.length).toBeGreaterThan(0);
    const byRep = (await t.owner.get('/reports/sales?groupBy=rep')).body;
    expect(byRep[0].label).toBe('rep1');
    const aging = (await t.acc.get('/reports/ar-aging')).body;
    expect(aging.find((r: any) => r.code === 'C002').unapplied_credits).toBe('-6.380');
    expect((await t.rep.get('/reports/dashboard')).status).toBe(403);
  });

  it('المستندات المعتمدة لا تُعدّل ولا تُحذف حتى مباشرة من قاعدة البيانات', async () => {
    const c = new Client({ connectionString: process.env.DATABASE_URL });
    await c.connect();
    try {
      await c.query('BEGIN');
      const tid = (await c.query(`SELECT resolve_tenant('acme') AS id`)).rows[0].id;
      await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [tid]);
      await expect(c.query(`UPDATE invoices SET total = 1 WHERE id = $1`, [cashInvoice.id])).rejects.toThrow(/IMMUTABLE/);
      await c.query('ROLLBACK');
      await c.query('BEGIN');
      await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [tid]);
      await expect(c.query(`DELETE FROM journal_lines`)).rejects.toThrow(/IMMUTABLE|permission/);
      await c.query('ROLLBACK');
    } finally {
      await c.end();
    }
  });

  it('عزل الشركات (RLS): شركة ثانية لا ترى أي بيانات', async () => {
    const other = await setupTenant(app, 'other');
    expect((await other.owner.get('/customers')).body.length).toBe(0);
    expect((await other.owner.get('/invoices')).body.length).toBe(0);
    expect((await other.owner.get(`/invoices/${cashInvoice.id}`)).status).toBe(404);

    const c = new Client({ connectionString: process.env.DATABASE_URL });
    await c.connect();
    try {
      // بدون تحديد الشركة: صفر صفوف حتى لو كان الاستعلام بلا شروط
      expect((await c.query(`SELECT count(*)::int AS n FROM invoices`)).rows[0].n).toBe(0);
      expect((await c.query(`SELECT count(*)::int AS n FROM tenants`)).rows[0].n).toBe(0);
    } finally {
      await c.end();
    }
  });
});
