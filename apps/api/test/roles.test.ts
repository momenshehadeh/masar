import { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Api, bootApp, setupTenant, shutdown } from './helpers';

/** كل دور يقرأ ما يخص عمله فقط؛ المالك يرى كل شيء */
describe('صلاحيات العرض حسب الدور', () => {
  let app: INestApplication;
  let t: Awaited<ReturnType<typeof setupTenant>>;
  let sm: Api;

  beforeAll(async () => {
    app = await bootApp();
    t = await setupTenant(app, 'roles');
    expect((await t.owner.post('/users', { username: 'salesmgr', fullName: 'مدير المبيعات', password: 'password-123', role: 'sales_manager' })).status).toBe(201);
    sm = await new Api(app).as('roles', 'salesmgr', 'password-123');
  });
  afterAll(async () => { await shutdown(app); });

  const matrix: Array<[string, Record<'owner' | 'sm' | 'sup' | 'acc' | 'store', boolean>]> = [
    ['/invoices', { owner: true, sm: true, sup: true, acc: true, store: false }],
    ['/payments', { owner: true, sm: true, sup: true, acc: true, store: false }],
    ['/customers', { owner: true, sm: true, sup: true, acc: true, store: false }],
    ['/returns', { owner: true, sm: true, sup: true, acc: true, store: true }],
    ['/reports/dashboard', { owner: true, sm: true, sup: true, acc: true, store: false }],
    ['/reports/products', { owner: true, sm: true, sup: true, acc: true, store: false }],
    ['/reports/returns-analysis', { owner: true, sm: true, sup: true, acc: true, store: true }],
    ['/settlements', { owner: true, sm: true, sup: true, acc: true, store: false }],
    ['/accounting/accounts', { owner: true, sm: false, sup: false, acc: true, store: false }],
    ['/stock/balances', { owner: true, sm: true, sup: true, acc: true, store: true }],
    ['/stock/documents', { owner: true, sm: true, sup: true, acc: true, store: true }],
    ['/products', { owner: true, sm: true, sup: true, acc: true, store: true }],
  ];

  for (const [path, allowed] of matrix) {
    it(path, async () => {
      const who = { owner: t.owner, sm, sup: t.sup, acc: t.acc, store: t.store };
      for (const [role, ok] of Object.entries(allowed)) {
        const status = (await who[role as keyof typeof who].get(path)).status;
        expect(`${role}:${status}`).toBe(`${role}:${ok ? 200 : 403}`);
      }
    });
  }

  it('المندوب يبقى قادراً على قراءة عملائه وفواتيره وتحصيلاته', async () => {
    for (const path of ['/customers', '/invoices', '/payments', '/returns', '/returns/reasons']) {
      expect((await t.rep.get(path)).status).toBe(200);
    }
    expect((await t.rep.get('/reports/dashboard')).status).toBe(403);
  });
});
