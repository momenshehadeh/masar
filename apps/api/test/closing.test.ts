import { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, setupTenant, shutdown } from './helpers';

/** الإقفال الشهري: بالترتيب، يمنع القيود داخل الشهر المقفل، وإعادة الفتح للمالك فقط */
describe('الإقفال الشهري', () => {
  let app: INestApplication;
  let t: Awaited<ReturnType<typeof setupTenant>>;
  let cashAcc: any; let capital: any; let rent: any; let cash: any;

  const month = (n: number) => {
    const now = new Date();
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + n, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  };
  const M2 = month(-2); const M1 = month(-1); const M0 = month(0);
  const at = (m: string, day = 15) => new Date(`${m}-${String(day).padStart(2, '0')}T09:00:00+03:00`).toISOString();
  const journal = (m: string, amount = '100') => t.acc.post('/accounting/journal', {
    date: at(m), description: `قيد اختبار ${m}`,
    lines: [{ accountId: cashAcc.id, debit: amount }, { accountId: capital.id, credit: amount }],
  });

  beforeAll(async () => {
    app = await bootApp();
    t = await setupTenant(app, 'closeco');
    const accounts = (await t.acc.get('/accounting/accounts')).body;
    cashAcc = accounts.find((a: any) => a.system_key === 'CASH_MAIN');
    capital = accounts.find((a: any) => a.code === '3101') ?? accounts.find((a: any) => a.type === 'equity');
    rent = (await t.acc.get('/expense-categories')).body.find((c: any) => c.code === '5305');
    cash = (await t.acc.get('/money-accounts')).body.find((m: any) => m.kind === 'cash');
    expect((await journal(M2)).status).toBe(201);
    expect((await journal(M1, '40')).status).toBe(201);
  });

  afterAll(async () => shutdown(app));

  it('الشهر التالي للإقفال هو أقدم شهر فيه حركات، مع قائمة الفحص والملخص', async () => {
    const p = (await t.acc.get('/closing/periods')).body;
    expect(p.lockedUntil).toBeNull();
    expect(p.nextToClose).toBe(M2);
    const c = (await t.acc.get('/closing/check')).body;
    expect(c.month).toBe(M2);
    expect(c.canClose).toBe(true);
    expect(c.checks.find((x: any) => x.key === 'balanced').level).toBe('ok');
    expect(c.summary.entries).toBe(1);
    expect(c.summary.cash).toBe('100.000');
    expect((await t.rep.get('/closing/periods')).status).toBe(403);
  });

  it('الإقفال بالترتيب فقط، ثم لا قيود بتاريخ داخل الشهر المقفل', async () => {
    expect((await t.acc.post('/closing/close', { month: M1 })).body.code).toBe('CLOSE_ORDER');
    const r = await t.acc.post('/closing/close', { month: M2, notes: 'تمت المراجعة' });
    expect(r.status).toBe(201);
    expect(r.body.lockedUntil.slice(0, 7)).toBe(M2);
    const j = await journal(M2);
    expect(j.status).toBe(409);
    expect(j.body.code).toBe('PERIOD_CLOSED');
    const e = await t.acc.post('/expenses', { accountId: rent.id, amount: '10', moneyAccountId: cash.id, date: at(M2, 20) });
    expect(e.status).toBe(409);
    // الشهر المفتوح يقبل عادي
    expect((await journal(M1, '5')).status).toBe(201);
    expect((await t.acc.post('/expenses', { accountId: rent.id, amount: '10', moneyAccountId: cash.id, date: at(M1, 20) })).status).toBe(201);
  });

  it('لا يُقفل الشهر الحالي', async () => {
    expect((await t.acc.post('/closing/close', { month: M1 })).status).toBe(201);
    const p = (await t.acc.get('/closing/periods')).body;
    expect(p.nextToClose).toBeNull();
    expect(p.history.length).toBe(2);
    expect((await t.acc.post('/closing/close', { month: M0 })).body.code).toBe('NOTHING_TO_CLOSE');
  });

  it('إعادة الفتح: للمالك فقط، لآخر شهر مقفل، وبسبب', async () => {
    expect((await t.acc.post('/closing/reopen', { month: M1, reason: 'تصحيح مصروف' })).status).toBe(403);
    expect((await t.owner.post('/closing/reopen', { month: M2, reason: 'تصحيح مصروف' })).body.code).toBe('REOPEN_ORDER');
    expect((await t.owner.post('/closing/reopen', { month: M1, reason: 'قصير' })).status).toBe(400);
    expect((await t.owner.post('/closing/reopen', { month: M1, reason: 'تصحيح قيد خاطئ' })).status).toBe(201);
    const p = (await t.acc.get('/closing/periods')).body;
    expect(p.lockedUntil.slice(0, 7)).toBe(M2);
    expect(p.nextToClose).toBe(M1);
    expect(p.history.find((h: any) => h.month === M1).status).toBe('reopened');
    expect((await journal(M1, '1')).status).toBe(201);
    expect((await journal(M2, '1')).status).toBe(409);
    // يُقفل من جديد بعد التصحيح
    expect((await t.acc.post('/closing/close', { month: M1 })).status).toBe(201);
  });
});
