import { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildJoFotaraXml, typeName } from '../src/modules/einvoice/jofotara';
import { bootApp, setupTenant, shutdown, uuid } from './helpers';

/** الفاتورة اليدوية، الإلغاء والتعديل بإشعار دائن، وإعدادات جوفوترة */
describe('فواتير المحاسب وجوفوترة', () => {
  let app: INestApplication;
  let t: Awaited<ReturnType<typeof setupTenant>>;
  let tea: any; let cust: any;
  const AT = { lat: 31.9539, lng: 35.9106 };
  const qtyIn = async (warehouseId: string) =>
    (await t.owner.get(`/stock/balances?warehouseId=${warehouseId}`)).body.find((r: any) => r.product_id === tea.id)?.qty ?? '0';
  const balanced = async () => {
    const tb = (await t.acc.get('/accounting/trial-balance')).body;
    expect(tb.totals.debit).toBe(tb.totals.credit);
  };

  beforeAll(async () => {
    app = await bootApp();
    t = await setupTenant(app, 'invadm');
    tea = (await t.owner.post('/products', {
      sku: 'T1', name: 'شاي', baseUnit: 'حبة', taxCategoryId: t.gst16.id, prices: [{ priceListId: t.priceList.id, unitName: 'حبة', price: '2.000' }],
    })).body;
    await t.store.post('/stock/receipts', { warehouseId: t.main.id, supplierName: 'مورد', lines: [{ productId: tea.id, qty: 100, unitCost: '1.000' }] });
    await t.store.post('/stock/transfers', { type: 'load', fromWarehouseId: t.main.id, toWarehouseId: t.van.id, lines: [{ productId: tea.id, qty: 20 }] });
    cust = (await t.owner.post('/customers', { code: 'C1', name: 'سوبرماركت', ...AT, assignedRepId: t.repId, creditLimit: '1000', visitDays: [0, 1, 2, 3, 4, 5, 6] })).body;
  });

  afterAll(async () => shutdown(app));

  it('فاتورة يدوية من المستودع الرئيسي بسعر وخصم يكتبهم المحاسب', async () => {
    const body = { clientUuid: uuid(), customerId: cust.id, warehouseId: t.main.id, paymentType: 'credit', lines: [{ productId: tea.id, qty: 10, unitPrice: 3, discountPct: 10 }] };
    expect((await t.rep.post('/invoices/manual', body)).status).toBe(403);
    expect((await t.sup.post('/invoices/manual', body)).status).toBe(403);
    const r = await t.acc.post('/invoices/manual', body);
    expect(r.status).toBe(201);
    expect(r.body.source).toBe('manual');
    expect(r.body.net_total).toBe('27.000');   // 10 × 3 − 10%
    expect(r.body.total).toBe('31.320');       // + 16%
    expect(r.body.rep_id).toBe(t.repId);       // مندوب العميل
    expect(await qtyIn(t.main.id)).toBe('70.000');
    // تاريخ لاحق مرفوض، والتاريخ السابق مقبول
    const future = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    expect((await t.acc.post('/invoices/manual', { ...body, clientUuid: uuid(), issuedOn: future })).status).toBe(400);
    const past = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10);
    const p = await t.acc.post('/invoices/manual', { ...body, clientUuid: uuid(), paymentType: 'cash', issuedOn: past, lines: [{ productId: tea.id, qty: 1 }] });
    expect(p.status).toBe(201);
    expect(p.body.total).toBe('2.320');        // سعر القائمة
    await balanced();
  });

  it('إلغاء فاتورة المندوب: المخزون يرجع للسيارة والقيد ينعكس، والفاتورة ما بتتغير', async () => {
    const inv = (await t.rep.post('/invoices', { clientUuid: uuid(), customerId: cust.id, paymentType: 'credit', ...AT, lines: [{ productId: tea.id, qty: 5 }] })).body;
    expect(await qtyIn(t.van.id)).toBe('15.000');
    expect((await t.rep.post(`/invoices/${inv.id}/cancel`, { reason: 'غلط' })).status).toBe(403);
    expect((await t.acc.post(`/invoices/${inv.id}/cancel`, { reason: '' })).status).toBe(400);
    const c = await t.acc.post(`/invoices/${inv.id}/cancel`, { reason: 'الفاتورة انكتبت بالغلط' });
    expect(c.status).toBe(201);
    expect(c.body.creditNote).toMatch(/^CN-/);
    expect(await qtyIn(t.van.id)).toBe('20.000');
    const after = (await t.acc.get(`/invoices/${inv.id}`)).body;
    expect(after.cancelled_at).toBeTruthy();
    expect(after.cancel_credit_note).toBe(c.body.creditNote);
    expect(after.einvoice_status).toBe('skipped'); // ما انبعتت للفوترة فما في داعي لإشعار دائن هناك
    expect(after.total).toBe(inv.total);
    expect((await t.acc.post(`/invoices/${inv.id}/cancel`, { reason: 'مرة ثانية' })).status).toBe(409);
    const ret = (await t.acc.get(`/returns/${c.body.returnId}`)).body;
    expect(ret.is_cancellation).toBe(true);
    expect(ret.einvoice_status).toBeNull();
    await balanced();
  });

  it('تعديل فاتورة مقبولة بالفوترة: إشعار دائن يُرسل + فاتورة جديدة مرتبطة', async () => {
    const inv = (await t.rep.post('/invoices', { clientUuid: uuid(), customerId: cust.id, paymentType: 'credit', ...AT, lines: [{ productId: tea.id, qty: 4 }] })).body;
    await t.acc.post('/einvoice/process');
    expect((await t.acc.get(`/invoices/${inv.id}`)).body.einvoice_status).toBe('accepted');
    const r = await t.acc.post(`/invoices/${inv.id}/replace`, {
      reason: 'الكمية الصحيحة 3', clientUuid: uuid(), customerId: cust.id, warehouseId: t.van.id, paymentType: 'credit', lines: [{ productId: tea.id, qty: 3 }],
    });
    expect(r.status).toBe(201);
    expect(r.body.replaces_number).toBe(inv.number);
    expect(r.body.rep_id).toBe(t.repId);
    expect(r.body.total).toBe('6.960');
    const old = (await t.acc.get(`/invoices/${inv.id}`)).body;
    expect(old.replaced_by_number).toBe(r.body.number);
    expect(old.einvoice_status).toBe('accepted');
    expect(await qtyIn(t.van.id)).toBe('17.000');
    const sent = (await t.acc.post('/einvoice/process')).body;
    expect(sent.sent).toBe(2); // الإشعار الدائن + الفاتورة الجديدة
    // فاتورة عليها دفعة ما بتنلغى
    const paidInv = (await t.rep.post('/invoices', { clientUuid: uuid(), customerId: cust.id, paymentType: 'credit', ...AT, lines: [{ productId: tea.id, qty: 1 }] })).body;
    await t.rep.post('/payments', { clientUuid: uuid(), customerId: cust.id, method: 'cash', amount: '1.000', allocations: [{ invoiceId: paidInv.id, amount: '1.000' }] });
    expect((await t.acc.post(`/invoices/${paidInv.id}/cancel`, { reason: 'تجربة' })).status).toBe(409);
    await balanced();
  });

  it('إعدادات جوفوترة: المالك بس، والمفتاح السري ما برجع', async () => {
    expect((await t.acc.put('/einvoice/settings', { provider: 'off' })).status).toBe(403);
    const bad = await t.owner.put('/einvoice/settings', { provider: 'jofotara', clientId: 'abc' });
    expect(bad.status).toBe(400);
    const off = await t.owner.put('/einvoice/settings', { provider: 'off', clientId: 'client-1', secretKey: 'super-secret-value', incomeSource: '1234567' });
    expect(off.status).toBe(200);
    expect(off.body.hasSecret).toBe(true);
    expect(JSON.stringify(off.body)).not.toContain('super-secret-value');
    expect((await t.acc.post('/einvoice/process')).body.provider).toBe('off');
    await t.owner.put('/einvoice/settings', { provider: 'mock' });
    expect((await t.acc.get('/einvoice/settings')).body.hasSecret).toBe(true);
  });

  it('XML جوفوترة: المبالغ متطابقة والرموز صحيحة', async () => {
    expect(typeName('cash', 'general')).toBe('012');
    expect(typeName('credit', 'general')).toBe('022');
    expect(typeName('cash', 'income')).toBe('011');
    const doc: any = {
      kind: 'invoice', number: 'INV-000001', uuid: '3f2b8c1e-7a4d-4e9b-9c2a-1d5e6f7a8b90', icv: 7, issuedAt: '', issuedOn: '2026-12-11', paymentType: 'cash',
      pricesIncludeTax: true, seller: { name: 'شركة & أخوانه', taxNumber: '12345678' }, buyer: { name: 'زبون', taxNumber: null },
      lines: [{ lineNo: 1, name: 'شاي', qty: '3.000', unitPrice: '1.160', discount: '0.348', net: '2.700', taxRate: '16.000', tax: '0.432', total: '3.132', taxKind: 'standard' }],
      totals: { net: '2.700', tax: '0.432', total: '3.132' },
    };
    const xml = buildJoFotaraXml(doc, { incomeSource: '1234567', family: 'general', cityCode: 'JO-AM' });
    expect(xml).toContain('<cbc:InvoiceTypeCode name="012">388</cbc:InvoiceTypeCode>');
    expect(xml).toContain('شركة &amp; أخوانه');
    expect(xml).toContain('<cbc:UUID>7</cbc:UUID>');
    expect(xml).toContain('<cbc:PriceAmount currencyID="JO">1.000000</cbc:PriceAmount>');
    expect(xml).toContain('<cbc:LineExtensionAmount currencyID="JO">2.700000</cbc:LineExtensionAmount>');
    expect(xml).toContain('<cbc:PayableAmount currencyID="JO">3.132000</cbc:PayableAmount>');
    expect(xml).toContain('<cbc:Percent>16</cbc:Percent>');
    const xmlFromApi = (await t.acc.get(`/einvoice/xml/invoice/${(await t.acc.get('/invoices')).body[0].id}`)).body.xml;
    expect(xmlFromApi).toContain('<Invoice ');
  });
});
