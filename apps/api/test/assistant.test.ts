import { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AssistantService } from '../src/modules/assistant/assistant.service';
import { bootApp, setupTenant, shutdown } from './helpers';

/** نموذج وهمي يعيد ردوداً جاهزة بالترتيب ويحفظ ما أُرسل له */
function fakeModel(replies: any[]) {
  const sent: any[] = [];
  return {
    sent,
    beta: {
      messages: {
        create: async (body: any) => {
          sent.push(structuredClone(body));
          const r = replies.shift();
          return { usage: { input_tokens: 10, output_tokens: 5 }, ...r };
        },
      },
    },
  };
}

const toolCall = (name: string, input: object, id = `tu_${name}`) => ({
  stop_reason: 'tool_use',
  content: [{ type: 'tool_use', id, name, input }],
});
const answer = (text: string) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });

describe('المساعد الذكي', () => {
  let app: INestApplication;
  let t: Awaited<ReturnType<typeof setupTenant>>;
  let svc: AssistantService;
  const ask = [{ role: 'user', content: 'كم بعنا اليوم؟' }];

  beforeAll(async () => {
    app = await bootApp();
    t = await setupTenant(app, 'ai');
    svc = app.get(AssistantService);
  });
  afterAll(async () => { await shutdown(app); });

  it('مغلق افتراضياً: 503 وواجهة الحالة تقول ذلك', async () => {
    expect((await t.acc.get('/assistant/status')).body).toEqual({ enabled: false, featureOn: true });
    expect((await t.acc.post('/assistant/chat', { messages: ask })).status).toBe(503);
  });

  it('المندوب لا يصل للمساعد', async () => {
    expect((await t.rep.post('/assistant/chat', { messages: ask })).status).toBe(403);
  });

  it('يشغّل الأداة على بيانات الشركة ويعيد إجابة النموذج', async () => {
    const m = fakeModel([toolCall('dashboard_today', {}), answer('بعتم اليوم 0.000 د.أ')]);
    (svc as any).client = m;
    const r = await t.acc.post('/assistant/chat', { messages: ask });
    expect(r.status).toBe(201);
    expect(r.body.reply).toBe('بعتم اليوم 0.000 د.أ');
    const result = m.sent[1].messages.at(-1).content[0];
    expect(result.type).toBe('tool_result');
    expect(result.is_error).toBeUndefined();
    expect(JSON.parse(result.content)).toHaveProperty('today');
    expect(m.sent[0].system[0].text).toContain('محاسب');
  });

  it('أمين المستودع لا تُعرض عليه أدوات المبيعات، ولا تُنفّذ لو طلبها النموذج', async () => {
    const m = fakeModel([toolCall('find_customers', {}), answer('ليست ضمن صلاحياتك')]);
    (svc as any).client = m;
    const r = await t.store.post('/assistant/chat', { messages: ask });
    expect(r.status).toBe(201);
    const names = m.sent[0].tools.map((x: any) => x.name);
    expect(names).toContain('stock_balances');
    expect(names).not.toContain('find_customers');
    expect(names).not.toContain('dashboard_today');
    const result = m.sent[1].messages.at(-1).content[0];
    expect(result.is_error).toBe(true);
    expect(result.content).not.toContain('{');
  });

  it('مدخلات خاطئة من النموذج ترجع له كخطأ بدل أن تفشل الطلب', async () => {
    const m = fakeModel([toolCall('sales_report', { group_by: 'planet' }), answer('تمام')]);
    (svc as any).client = m;
    const r = await t.owner.post('/assistant/chat', { messages: ask });
    expect(r.status).toBe(201);
    expect(m.sent[1].messages.at(-1).content[0].is_error).toBe(true);
  });

  it('المحاسب يرى القوائم المالية ومدير المبيعات لا', async () => {
    const m = fakeModel([answer('a'), answer('b')]);
    (svc as any).client = m;
    await t.acc.post('/assistant/chat', { messages: ask });
    await t.sup.post('/assistant/chat', { messages: ask });
    expect(m.sent[0].tools.map((x: any) => x.name)).toContain('income_statement');
    expect(m.sent[1].tools.map((x: any) => x.name)).not.toContain('income_statement');
  });

  it('يرفض محادثة لا تنتهي بسؤال المستخدم', async () => {
    expect((await t.acc.post('/assistant/chat', { messages: [...ask, { role: 'assistant', content: 'x' }] })).status).toBe(400);
  });
});
