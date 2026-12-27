import { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, setupTenant, shutdown } from './helpers';

/** مستودع ثانوي يُعبّأ بسحب من الرئيسي، حركات كل صنف، وتقرير المخزون لمدة */
describe('المستودعات الثانوية وحركات الأصناف', () => {
  let app: INestApplication;
  let t: Awaited<ReturnType<typeof setupTenant>>;
  let chips: any; let water: any; let sup: any; let branch: any;
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Amman' });
  const range = `from=${today}&to=${today}`;

  beforeAll(async () => {
    app = await bootApp();
    t = await setupTenant(app, 'trackco');
    chips = (await t.owner.post('/products', {
      sku: 'CH', name: 'شيبس', baseUnit: 'حبة', taxCategoryId: t.gst16.id, trackBatches: true, units: [{ name: 'كرتونة', factor: 24, barcode: '999111' }],
    })).body;
    water = (await t.owner.post('/products', { sku: 'WT', name: 'مياه', baseUnit: 'حبة', taxCategoryId: t.zero.id })).body;
    sup = (await t.acc.post('/suppliers', { code: 'S1', name: 'المصنع' })).body;
    branch = (await t.store.post('/warehouses', { code: 'WH2', name: 'مستودع ثانوي', type: 'branch' })).body;
  });
  afterAll(async () => shutdown(app));

  const receive = (warehouseId: string, extra: object = {}) => t.store.post('/purchases', {
    warehouseId, supplierId: sup.id,
    lines: [
      { productId: chips.id, unitId: chips.units.find((u: any) => !u.is_base).id, qty: 10, unitCost: '2.400', batchNo: 'B1', expiryDate: '2030-06-01', productionDate: '2026-01-15', ...extra },
      { productId: water.id, qty: 50, unitCost: '0.100', productionDate: '2026-02-01' },
    ],
  });

  it('الاستلام من المورد على الرئيسي فقط', async () => {
    expect((await receive(branch.id)).body.error?.code ?? (await receive(branch.id)).body.code).toBe('WAREHOUSE_TYPE');
    expect((await receive(t.main.id, { productionDate: '2031-01-01' })).status).toBe(400);
    const r = await receive(t.main.id);
    expect(r.status).toBe(201);
    expect(String(r.body.lines.find((l: any) => l.sku === 'CH').production_date).slice(0, 10)).toBe('2026-01-15');
  });

  it('سحب من الرئيسي للثانوي، والكرتونة تظهر مع الرصيد', async () => {
    const r = await t.store.post('/stock/transfers', { type: 'transfer', fromWarehouseId: t.main.id, toWarehouseId: branch.id, lines: [{ productId: chips.id, qty: 48 }] });
    expect(r.status).toBe(201);
    const b = (await t.store.get(`/stock/balances?warehouseId=${branch.id}`)).body;
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ qty: '48.000', carton_unit: 'كرتونة' });
    expect(Number(b[0].carton_factor)).toBe(24);
  });

  it('حركات الصنف: دخول وخروج مع الجهة والرصيد بعد الحركة', async () => {
    await t.store.post('/stock/transfers', { type: 'damage_writeoff', fromWarehouseId: t.main.id, notes: 'كسر', lines: [{ productId: chips.id, qty: 2 }] });
    const r = await t.store.get(`/stock/movements?${range}&productId=${chips.id}&warehouseId=${t.main.id}`);
    expect(r.status).toBe(200);
    expect(r.body.rows.map((m: any) => [m.doc_type, Number(m.qty), Number(m.balance), m.party])).toEqual([
      ['damage_writeoff', -2, 190, t.damaged.name],
      ['transfer', -48, 192, branch.name],
      ['receipt', 240, 240, 'المصنع'],
    ]);
    expect(r.body.rows[2].doc_number).toMatch(/^GRN-/);
    const out = (await t.store.get(`/stock/movements?${range}&productId=${chips.id}&warehouseId=${t.main.id}&direction=out`)).body.rows;
    expect(out).toHaveLength(2);
    expect(Number(out[0].balance)).toBe(190);
    expect((await t.rep.get(`/stock/movements?${range}`)).status).toBe(403);
    expect((await t.store.get('/stock/movements')).status).toBe(400);
  });

  it('تقرير المخزون: المسحوب والمتوفر والمورد وتاريخ الإنتاج', async () => {
    const all = (await t.acc.get(`/stock/report?${range}`)).body;
    const ch = all.find((x: any) => x.sku === 'CH');
    // كل المستودعات: السحب الداخلي للثانوي لا يُحسب، الإتلاف فقط
    expect(Number(ch.withdrawn)).toBe(2);
    expect(Number(ch.available)).toBe(238);
    expect(ch.supplier_name).toBe('المصنع');
    expect(String(ch.production_date).slice(0, 10)).toBe('2026-01-15');
    expect(ch.issued_at).toBeTruthy();
    const w = all.find((x: any) => x.sku === 'WT');
    expect(Number(w.withdrawn)).toBe(0);
    expect(w.issued_at).toBeNull();
    expect(String(w.production_date).slice(0, 10)).toBe('2026-02-01');
    const main = (await t.acc.get(`/stock/report?${range}&warehouseId=${t.main.id}`)).body.find((x: any) => x.sku === 'CH');
    expect([Number(main.withdrawn), Number(main.available)]).toEqual([50, 190]);
    // مدة قديمة: لا سحب، والرصيد الحالي يبقى ظاهراً
    const old = (await t.acc.get('/stock/report?from=2020-01-01&to=2020-01-31')).body.find((x: any) => x.sku === 'CH');
    expect([Number(old.withdrawn), Number(old.available)]).toEqual([0, 238]);
  });

  it('البحث بباركود الكرتونة', async () => {
    const r = (await t.owner.get('/products?search=999111')).body;
    expect(r.map((p: any) => p.sku)).toEqual(['CH']);
  });
});
