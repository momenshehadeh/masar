import { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, setupTenant, shutdown, uuid } from './helpers';

/** المالية: صناديق وبنوك، تحويلات، دفتر الشيكات (وارد/صادر، تحصيل/ارتداد)، المصاريف وإلغاؤها */
describe('المصاريف والشيكات والبنوك', () => {
  let app: INestApplication;
  let t: Awaited<ReturnType<typeof setupTenant>>;
  let cash: any; let bank: any; let bank2: any; let customer: any; let supplier: any;
  const bal = async (id: string) => (await t.acc.get(`/money-accounts/${id}`)).body.balance;

  beforeAll(async () => {
    app = await bootApp();
    t = await setupTenant(app, 'finco');
    const ma = (await t.acc.get('/money-accounts')).body;
    cash = ma.find((m: any) => m.kind === 'cash');
    bank = ma.find((m: any) => m.kind === 'bank');
    customer = (await t.owner.post('/customers', { code: 'C1', name: 'بقالة', assignedRepId: t.repId, creditLimit: '1000' })).body;
    supplier = (await t.acc.post('/suppliers', { code: 'S1', name: 'مورد', openingBalance: '500' })).body;
  });

  afterAll(async () => shutdown(app));

  it('الصندوق والبنك الافتراضيان، وإضافة بنك ثانٍ بحساب جديد في الدليل', async () => {
    expect(cash.name).toBe('الصندوق الرئيسي');
    expect(bank.gl_code).toBe('1104');
    expect((await t.rep.get('/money-accounts/' + bank.id)).status).toBe(403);
    const r = await t.acc.post('/money-accounts', { kind: 'bank', name: 'بنك الإسكان', bankName: 'بنك الإسكان', iban: 'JO00HBHO' });
    expect(r.status).toBe(201);
    bank2 = r.body;
    expect(bank2.gl_code).toBe('110401');
    const cats = (await t.acc.get('/expense-categories')).body;
    expect(cats.map((c: any) => c.code)).toContain('5303');
  });

  it('تحويل نقدية من الصندوق للبنك', async () => {
    await t.acc.post('/payments', { clientUuid: uuid(), customerId: customer.id, method: 'cash', amount: '300', moneyAccountId: cash.id });
    expect(await bal(cash.id)).toBe('300.000');
    const r = await t.acc.post('/money-transfers', { fromAccountId: cash.id, toAccountId: bank2.id, amount: '200' });
    expect(r.status).toBe(201);
    expect(r.body.number).toBe('TRN-000001');
    expect(await bal(cash.id)).toBe('100.000');
    expect(await bal(bank2.id)).toBe('200.000');
    const st = (await t.acc.get(`/money-accounts/${bank2.id}/statement`)).body;
    expect(st.lines).toHaveLength(1);
  });

  it('شيك وارد من عميل: يدخل الدفتر، يحصَّل في البنك، ولا يُحصَّل مرتين', async () => {
    const p = await t.rep.post('/payments', { clientUuid: uuid(), customerId: customer.id, method: 'cheque', amount: '150', chequeNo: 'CH-1', chequeDueDate: '2026-12-20', bankName: 'العربي' });
    expect(p.status).toBe(201);
    const list = (await t.acc.get('/cheques?direction=in&status=pending')).body;
    expect(list).toHaveLength(1);
    expect(list[0].party_name).toBe('بقالة');
    expect((await t.acc.get('/cheques-summary')).body.in_pending).toBe('150.000');

    expect((await t.acc.post(`/cheques/${list[0].id}/action`, { action: 'clear' })).status).toBe(400);
    expect((await t.acc.post(`/cheques/${list[0].id}/action`, { action: 'clear', moneyAccountId: cash.id })).status).toBe(400);
    const r = await t.acc.post(`/cheques/${list[0].id}/action`, { action: 'clear', moneyAccountId: bank.id });
    expect(r.status).toBe(201);
    expect(r.body.status).toBe('cleared');
    expect(await bal(bank.id)).toBe('150.000');
    expect((await t.acc.post(`/cheques/${list[0].id}/action`, { action: 'bounce', note: 'x' })).status).toBe(400);
  });

  it('شيك وارد مرتد يرجع الدين على العميل', async () => {
    const before = (await t.acc.get(`/customers/${customer.id}`)).body.balance;
    await t.acc.post('/payments', { clientUuid: uuid(), customerId: customer.id, method: 'cheque', amount: '80', chequeNo: 'CH-2', chequeDueDate: '2026-12-21' });
    const ch = (await t.acc.get('/cheques?direction=in&status=pending')).body[0];
    expect((await t.acc.post(`/cheques/${ch.id}/action`, { action: 'bounce' })).status).toBe(400);
    const r = await t.acc.post(`/cheques/${ch.id}/action`, { action: 'bounce', note: 'رصيد غير كافٍ' });
    expect(r.body.status).toBe('bounced');
    expect((await t.acc.get(`/customers/${customer.id}`)).body.balance).toBe(before);
  });

  it('شيك صادر لمورد: يُصرف من البنك، والمرتد يرجع الدين للمورد', async () => {
    await t.acc.post('/supplier-payments', { supplierId: supplier.id, method: 'cheque', amount: '100', chequeNo: 'OUT-1', chequeDueDate: '2026-12-25' });
    await t.acc.post('/supplier-payments', { supplierId: supplier.id, method: 'cheque', amount: '50', chequeNo: 'OUT-2', chequeDueDate: '2026-12-26' });
    expect((await t.acc.get(`/suppliers/${supplier.id}`)).body.balance).toBe('350.000');
    const out = (await t.acc.get('/cheques?direction=out&status=pending')).body;
    expect(out).toHaveLength(2);
    const one = out.find((c: any) => c.cheque_no === 'OUT-1');
    const two = out.find((c: any) => c.cheque_no === 'OUT-2');
    await t.acc.post(`/cheques/${one.id}/action`, { action: 'clear', moneyAccountId: bank.id });
    expect(await bal(bank.id)).toBe('50.000');
    await t.acc.post(`/cheques/${two.id}/action`, { action: 'bounce', note: 'خطأ بالتوقيع' });
    expect((await t.acc.get(`/suppliers/${supplier.id}`)).body.balance).toBe('400.000');
  });

  it('سند صرف بحوالة من بنك محدد', async () => {
    const r = await t.acc.post('/supplier-payments', { supplierId: supplier.id, method: 'transfer', amount: '20', moneyAccountId: bank2.id });
    expect(r.status).toBe(201);
    expect(await bal(bank2.id)).toBe('180.000');
    expect((await t.acc.post('/supplier-payments', { supplierId: supplier.id, method: 'transfer', amount: '1', moneyAccountId: cash.id })).status).toBe(400);
  });

  it('مصروف من الصندوق بضريبة، ومصروف وقود من كاش المندوب ينقص ما عليه تسليمه', async () => {
    const cat = (await t.acc.get('/expense-categories')).body;
    const rent = cat.find((c: any) => c.code === '5305');
    const fuel = cat.find((c: any) => c.code === '5303');
    expect((await t.store.post('/expenses', { accountId: rent.id, amount: '10', moneyAccountId: cash.id })).status).toBe(403);
    const e = await t.acc.post('/expenses', { accountId: rent.id, amount: '50', taxAmount: '8', moneyAccountId: cash.id, payee: 'المالك' });
    expect(e.status).toBe(201);
    expect(e.body.number).toBe('EXP-000001');
    expect(await bal(cash.id)).toBe('42.000');

    // المندوب حصّل 30 نقداً، ودفع 12 وقود من الكاش
    await t.rep.post('/payments', { clientUuid: uuid(), customerId: customer.id, method: 'cash', amount: '30' });
    const f = await t.acc.post('/expenses', { accountId: fuel.id, amount: '12', repId: t.repId, warehouseId: t.van.id });
    expect(f.status).toBe(201);
    const prev = (await t.acc.get(`/settlements/preview/${t.repId}`)).body;
    expect(prev.expectedCash).toBe('18.000');

    const sum = (await t.acc.get('/expenses-summary')).body;
    expect(sum.find((s: any) => s.code === '5305').amount).toBe('50.000');

    // سياسة الإدخال: إما صندوق أو مندوب
    expect((await t.acc.post('/expenses', { accountId: rent.id, amount: '1' })).status).toBe(400);
    // تصنيف غير مسموح (حساب نظامي)
    const accts = (await t.acc.get('/accounting/accounts')).body;
    const cogs = accts.find((a: any) => a.system_key === 'COGS');
    expect((await t.acc.post('/expenses', { accountId: cogs.id, amount: '1', moneyAccountId: cash.id })).status).toBe(400);
  });

  it('إلغاء مصروف بقيد عكسي مرة واحدة فقط', async () => {
    const list = (await t.acc.get('/expenses')).body;
    const rent = list.find((e: any) => e.number === 'EXP-000001');
    const r = await t.acc.post(`/expenses/${rent.id}/void`, { reason: 'تسجيل مكرر' });
    expect(r.status).toBe(201);
    expect(r.body.status).toBe('void');
    expect(await bal(cash.id)).toBe('100.000');
    expect((await t.acc.post(`/expenses/${rent.id}/void`, { reason: 'مرة ثانية' })).status).toBe(400);
    const sum = (await t.acc.get('/expenses-summary')).body;
    expect(sum.find((s: any) => s.code === '5305')).toBeUndefined();
    const tb = (await t.acc.get('/accounting/trial-balance')).body;
    expect(tb.balanced).toBe(true);
  });
});
