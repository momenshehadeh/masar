import { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, setupTenant, shutdown, uuid } from './helpers';

/** السيارات والرواتب: ملف السيارة وتكلفتها، الموظفون، السلف، مسيّر الرواتب مع الضمان والعمولة، الترحيل والدفع */
describe('السيارات والرواتب', () => {
  let app: INestApplication;
  let t: Awaited<ReturnType<typeof setupTenant>>;
  let cash: any; let bank: any; let repEmp: any; let accEmp: any; let payroll: any;
  const AT = { lat: 31.9539, lng: 35.9106 };
  const month = new Date().toISOString().slice(0, 7);
  const trial = async () => (await t.acc.get('/accounting/trial-balance')).body;
  const accBal = async (code: string) => {
    const a = (await t.acc.get('/accounting/accounts')).body.find((x: any) => x.code === code);
    return a.balance;
  };

  beforeAll(async () => {
    app = await bootApp();
    t = await setupTenant(app, 'hrco');
    const ma = (await t.acc.get('/money-accounts')).body;
    cash = ma.find((m: any) => m.kind === 'cash');
    bank = ma.find((m: any) => m.kind === 'bank');
    // مبيعات المندوب: 100 حبة × 1.000 بدون ضريبة = 100 صافي
    const water = (await t.owner.post('/products', {
      sku: 'W1', name: 'مياه', baseUnit: 'حبة', taxCategoryId: t.zero.id, prices: [{ priceListId: t.priceList.id, unitName: 'حبة', price: '1.000' }],
    })).body;
    await t.store.post('/stock/receipts', { warehouseId: t.main.id, supplierName: 'مورد', lines: [{ productId: water.id, qty: 200, unitCost: '0.500' }] });
    await t.store.post('/stock/transfers', { type: 'load', fromWarehouseId: t.main.id, toWarehouseId: t.van.id, lines: [{ productId: water.id, qty: 150 }] });
    const c = (await t.owner.post('/customers', { code: 'C1', name: 'بقالة', ...AT, assignedRepId: t.repId, visitDays: [0, 1, 2, 3, 4, 5, 6] })).body;
    const inv = await t.rep.post('/invoices', { clientUuid: uuid(), customerId: c.id, paymentType: 'cash', ...AT, lines: [{ productId: water.id, qty: 100 }] });
    expect(inv.status).toBe(201);
  });

  afterAll(async () => shutdown(app));

  it('ملف السيارة: بيانات الترخيص، وتكلفتها مقابل مبيعاتها والكيلومترات', async () => {
    const soon = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    const u = await t.acc.patch(`/vehicles/${t.van.id}`, { vehicleMake: 'تويوتا', vehicleModel: 'هايس', vehicleYear: 2020, licenseExpiry: soon });
    expect(u.status).toBe(200);
    expect(u.body.vehicle.license_days).toBe(10);
    expect((await t.rep.get('/vehicles')).status).toBe(403);
    const cats = (await t.acc.get('/expense-categories')).body;
    const fuel = cats.find((x: any) => x.code === '5303');
    const maint = cats.find((x: any) => x.code === '5304');
    expect(cats.find((x: any) => x.code === '5302')).toBeUndefined(); // الرواتب من المسيّر فقط
    await t.acc.post('/expenses', { accountId: fuel.id, amount: '20', moneyAccountId: cash.id, warehouseId: t.van.id, odometer: 10000 });
    await t.acc.post('/expenses', { accountId: fuel.id, amount: '25', moneyAccountId: cash.id, warehouseId: t.van.id, odometer: 10450 });
    await t.acc.post('/expenses', { accountId: maint.id, amount: '35', moneyAccountId: cash.id, warehouseId: t.van.id });
    const v = (await t.acc.get('/vehicles')).body.find((x: any) => x.id === t.van.id);
    expect(v.fuel).toBe('45.000');
    expect(v.maintenance).toBe('35.000');
    expect(v.cost).toBe('80.000');
    expect(v.sales).toBe('100.000');
    expect(v.cost_pct).toBe('80.00');
    expect(v.km).toBe(450);
    const d = (await t.acc.get(`/vehicles/${t.van.id}`)).body;
    expect(d.expenses.length).toBe(3);
    expect(d.months.length).toBe(6);
  });

  it('الموظفون والسلف', async () => {
    const users = (await t.acc.get('/employees/linkable-users')).body;
    expect(users.find((x: any) => x.id === t.repId)).toBeTruthy();
    repEmp = (await t.acc.post('/employees', { code: 'E1', fullName: 'المندوب الأول', userId: t.repId, basicSalary: '400', allowances: '50', commissionPct: 2 })).body;
    accEmp = (await t.acc.post('/employees', { code: 'E2', fullName: 'المحاسبة', basicSalary: '600', incomeTax: '10', sscEnrolled: true })).body;
    expect(repEmp.id).toBeTruthy();
    expect((await t.acc.post('/employees', { code: 'E3', fullName: 'مكرر', userId: t.repId, basicSalary: '1' })).status).toBe(409);
    expect((await t.rep.get('/employees')).status).toBe(403);
    const a = await t.acc.post('/employee-advances', { employeeId: repEmp.id, amount: '100', moneyAccountId: cash.id });
    expect(a.status).toBe(201);
    expect(a.body.number).toBe('ADV-000001');
    expect((await t.acc.get(`/employees/${repEmp.id}`)).body.employee.advance_balance).toBe('100.000');
  });

  it('مسيّر الرواتب: الضمان والعمولة وخصم السلفة تلقائياً', async () => {
    const r = await t.acc.post('/payrolls', { month });
    expect(r.status).toBe(201);
    payroll = r.body;
    const rep = payroll.lines.find((l: any) => l.employee_id === repEmp.id);
    expect(rep.sales_base).toBe('100.000');
    expect(rep.commission).toBe('2.000');
    expect(rep.ssc_base).toBe('450.000');
    expect(rep.ssc_employee).toBe('33.750'); // 7.5%
    expect(rep.ssc_employer).toBe('64.125'); // 14.25%
    expect(rep.gross).toBe('452.000');
    expect(rep.advance_deduction).toBe('100.000');
    expect(rep.net).toBe('318.250'); // 452 − 33.75 − 100
    const acc = payroll.lines.find((l: any) => l.employee_id === accEmp.id);
    expect(acc.net).toBe('545.000'); // 600 − 45 − 10
    expect((await t.acc.post('/payrolls', { month })).body.code).toBe('PAYROLL_EXISTS');

    // تعديل السطر: إضافي 20، خصم غياب 15، سلفة 50 فقط
    const e = await t.acc.patch(`/payrolls/${payroll.payroll.id}/lines/${rep.id}`, { additions: '20', deductions: '15', advanceDeduction: '50' });
    expect(e.status).toBe(200);
    const rep2 = e.body.lines.find((l: any) => l.id === rep.id);
    expect(rep2.gross).toBe('472.000');
    expect(rep2.net).toBe('373.250'); // 472 − 33.75 − 15 − 50
    expect((await t.acc.patch(`/payrolls/${payroll.payroll.id}/lines/${rep.id}`, { advanceDeduction: '150' })).body.code).toBe('ADVANCE_TOO_HIGH');
    expect((await t.acc.patch(`/payrolls/${payroll.payroll.id}/lines/${rep.id}`, { deductions: '900' })).body.code).toBe('NET_NEGATIVE');
  });

  it('الترحيل ثم الدفع: القيود والأرصدة', async () => {
    expect((await t.acc.post(`/payrolls/${payroll.payroll.id}/pay`, { moneyAccountId: bank.id })).body.code).toBe('PAYROLL_DRAFT');
    const p = await t.acc.post(`/payrolls/${payroll.payroll.id}/post`, {});
    expect(p.status).toBe(201);
    expect(p.body.payroll.status).toBe('posted');
    expect(p.body.totals.net).toBe('918.250');
    expect(await accBal('2103')).toBe('-918.250'); // رواتب مستحقة (دائن)
    expect(await accBal('2104')).toBe('-228.375'); // ضمان: (33.75 + 64.125) + (45 + 85.5)
    expect(await accBal('2105')).toBe('-10.000');
    expect(await accBal('5302')).toBe('1055.000'); // 450 + 20 + 600 − 15
    expect(await accBal('5311')).toBe('2.000');
    expect(await accBal('5310')).toBe('149.625');
    expect(await accBal('1402')).toBe('50.000'); // سلفة 100 − خصم 50
    const rep = p.body.lines.find((l: any) => l.employee_id === repEmp.id);
    expect((await t.acc.patch(`/payrolls/${payroll.payroll.id}/lines/${rep.id}`, { additions: '1' })).body.code).toBe('PAYROLL_POSTED');
    expect((await t.acc.delete(`/payrolls/${payroll.payroll.id}`)).body.code).toBe('PAYROLL_POSTED');

    const pay = await t.acc.post(`/payrolls/${payroll.payroll.id}/pay`, { moneyAccountId: bank.id });
    expect(pay.status).toBe(201);
    expect(pay.body.payroll.status).toBe('paid');
    expect(await accBal('2103')).toBe('0.000');
    expect((await t.acc.post(`/payrolls/${payroll.payroll.id}/pay`, { moneyAccountId: bank.id })).body.code).toBe('PAYROLL_PAID');
    expect((await t.acc.get(`/employees/${repEmp.id}`)).body.employee.advance_balance).toBe('50.000');
    const tb = await trial();
    expect(tb.balanced).toBe(true);
  });
});
