import { INestApplication } from '@nestjs/common';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AssistantService } from '../src/modules/assistant/assistant.service';
import { platform } from '../src/modules/tenants/platform-cli';
import { bootApp, setupTenant, shutdown } from './helpers';

const OWNER_URL = process.env.OWNER_DATABASE_URL!;
const APP_URL = process.env.DATABASE_URL!;

describe('المزايا الإضافية لكل شركة', () => {
  let app: INestApplication;
  let t: Awaited<ReturnType<typeof setupTenant>>;
  const ask = { messages: [{ role: 'user', content: 'كم بعنا اليوم؟' }] };

  beforeAll(async () => {
    app = await bootApp();
    t = await setupTenant(app, 'basic-co', []);
    (app.get(AssistantService) as any).client = {
      beta: { messages: { create: async () => ({ usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: 'end_turn', content: [{ type: 'text', text: 'تمام' }] }) } },
    };
  });
  afterAll(async () => { await shutdown(app); });

  it('الشركة الجديدة على النظام الأساسي: المساعد مقفل لها', async () => {
    expect((await t.owner.get('/auth/me')).body.features).toEqual([]);
    expect((await t.acc.get('/assistant/status')).body.featureOn).toBe(false);
    const r = await t.acc.post('/assistant/chat', ask);
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('FEATURE_OFF');
  });

  it('تفعيل الميزة من سطر أوامر المنصة يفتحها لهذه الشركة فقط', async () => {
    expect(await platform(['features', 'basic-co', '+ai_assistant'], OWNER_URL)).toContain('المساعد الذكي');
    expect((await t.owner.get('/auth/me')).body.features).toEqual(['ai_assistant']);
    expect((await t.acc.post('/assistant/chat', ask)).body.reply).toBe('تمام');

    await platform(['features', 'basic-co', '-ai_assistant'], OWNER_URL);
    expect((await t.acc.post('/assistant/chat', ask)).status).toBe(403);
  });

  it('يرفض مفتاح ميزة غير معروف', async () => {
    await expect(platform(['features', 'basic-co', '+flying'], OWNER_URL)).rejects.toThrow('غير معروفة');
  });

  it('الشركة لا تقدر تفعّل مزاياها بنفسها حتى لو وصلت لقاعدة البيانات بدور التطبيق', async () => {
    const tenantId = (await t.owner.get('/settings')).body.id;
    const c = new Client({ connectionString: APP_URL });
    await c.connect();
    try {
      await c.query('BEGIN');
      await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId]);
      await expect(c.query(`UPDATE tenants SET features = ARRAY['ai_assistant'] WHERE id = app_tenant_id()`)).rejects.toThrow(/permission denied/);
      await c.query('ROLLBACK');
    } finally {
      await c.end();
    }
    // الإعدادات العادية ما زالت تتعدل من الواجهة
    expect((await t.owner.patch('/settings', { phone: '0790000000' })).body.phone).toBe('0790000000');
  });
});
