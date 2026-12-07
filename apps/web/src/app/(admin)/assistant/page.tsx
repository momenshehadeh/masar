'use client';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/icons';
import { Markdown } from '@/components/markdown';
import { Button, Card, cx, Loading, PageHeader, Spinner } from '@/components/ui';
import { errMsg, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/lib/hooks';
import { Role } from '@/lib/roles';

interface Turn { role: 'user' | 'assistant'; content: string }

const STORE = 'masar.assistant';
const MAX_TURNS = 20;

const SUGGESTIONS: Record<Role, string[]> = {
  owner: ['كم بعنا اليوم ومين أفضل مندوب؟', 'مين العملاء اللي ذممهم أقدم من 90 يوم؟', 'أكثر 5 أصناف ربحاً هذا الشهر', 'شو صافي الربح هذا الشهر حسب قائمة الدخل؟'],
  sales_manager: ['كم بعنا اليوم ومين أفضل مندوب؟', 'قارن مبيعات المناطق هذا الشهر', 'أكثر 5 أصناف ربحاً هذا الشهر', 'مين العملاء اللي تجاوزوا حد الائتمان؟'],
  supervisor: ['كم بعنا اليوم ومين أفضل مندوب؟', 'شو المرتجعات اللي بانتظار الموافقة؟', 'مين العملاء اللي ذممهم أقدم من 60 يوم؟', 'مبيعات كل مندوب هذا الأسبوع'],
  accountant: ['شو صافي الربح هذا الشهر؟', 'مين العملاء اللي ذممهم أقدم من 90 يوم؟', 'كم حصّلنا هذا الأسبوع؟', 'كم قيمة المخزون الحالية؟'],
  storekeeper: ['شو الأصناف اللي بتنتهي خلال 30 يوم؟', 'كم الرصيد بالمستودع الرئيسي من كل صنف؟', 'شو المرتجعات التالفة هذا الشهر؟', 'شو الموجود بسيارة المندوب أحمد؟'],
  rep: [],
};

function load(): Turn[] {
  try { return JSON.parse(sessionStorage.getItem(STORE) ?? '[]'); } catch { return []; }
}
function save(turns: Turn[]) {
  try { sessionStorage.setItem(STORE, JSON.stringify(turns)); } catch { /* ignore */ }
}

export default function AssistantPage() {
  const { user } = useAuth();
  const status = useApi<{ enabled: boolean }>('/assistant/status');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => setTurns(load()), []);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [turns, busy]);

  async function send(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    const next = [...turns, { role: 'user' as const, content: q }];
    setTurns(next);
    setDraft('');
    setError(null);
    setBusy(true);
    try {
      const r = await post<{ reply: string }>('/assistant/chat', { messages: next.slice(-MAX_TURNS) });
      const done = [...next, { role: 'assistant' as const, content: r.reply }];
      setTurns(done);
      save(done);
    } catch (e) {
      setError(errMsg(e));
      setTurns(turns);
      setDraft(q);
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  function reset() {
    setTurns([]);
    setError(null);
    save([]);
  }

  if (status.loading) return <Loading rows={3} />;
  if (!status.data?.enabled) {
    return (
      <>
        <PageHeader title="المساعد الذكي" subtitle="اسأل عن مبيعاتك ومخزونك وحساباتك بالعربي" />
        <Card>
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-3 text-muted"><Icon name="sparkles" /></span>
            <div className="text-sm">
              <p className="font-semibold">المساعد غير مفعّل بعد على هذا الخادم</p>
              <p className="mt-1 text-muted">يفعّله مدير النظام بربط الخادم بخدمة الذكاء الاصطناعي في أمازون (Amazon Bedrock). بعدها تظهر هنا المحادثة مباشرة.</p>
            </div>
          </div>
        </Card>
      </>
    );
  }

  const suggestions = SUGGESTIONS[user?.role ?? 'owner'] ?? [];

  return (
    <div className="flex h-[calc(100dvh-7rem)] flex-col lg:h-[calc(100dvh-3.5rem)]">
      <PageHeader title="المساعد الذكي" subtitle="اسأل عن مبيعاتك ومخزونك وحساباتك، ويجاوبك من بيانات شركتك حسب صلاحياتك"
        actions={turns.length > 0 && <Button variant="ghost" size="sm" icon="refresh" onClick={reset} disabled={busy}>محادثة جديدة</Button>} />

      <div className="flex-1 overflow-y-auto pb-4" aria-live="polite">
        {turns.length === 0 ? (
          <div className="mx-auto mt-6 max-w-2xl text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-soft text-brand-fg"><Icon name="sparkles" size={24} /></span>
            <p className="mt-3 font-semibold">أهلاً {user?.full_name}، شو بدك تعرف؟</p>
            <p className="mt-1 text-sm text-muted">جرّب واحد من هدول أو اكتب سؤالك:</p>
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {suggestions.map((s) => (
                <button key={s} onClick={() => send(s)} className="card p-3 text-start text-sm transition hover:border-line-strong">{s}</button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-4">
            {turns.map((t, i) => (
              <div key={i} className={cx('flex', t.role === 'user' ? 'justify-start' : 'justify-end')}>
                <div className={cx('max-w-[90%] rounded-2xl px-4 py-2.5 text-sm',
                  t.role === 'user' ? 'bg-brand text-white' : 'card')}>
                  {t.role === 'user' ? <p className="whitespace-pre-wrap leading-7">{t.content}</p> : <Markdown text={t.content} />}
                </div>
              </div>
            ))}
            {busy && (
              <div className="flex justify-end">
                <div className="card flex items-center gap-2 px-4 py-3 text-sm text-muted"><Spinner size={16} /> يبحث في بياناتك…</div>
              </div>
            )}
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="mx-auto w-full max-w-3xl">
        {error && <p className="mb-2 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad" role="alert">{error}</p>}
        <form onSubmit={(e) => { e.preventDefault(); send(draft); }} className="card flex items-end gap-2 p-2">
          <label htmlFor="ask" className="sr-only">سؤالك</label>
          <textarea id="ask" ref={inputRef} value={draft} onChange={(e) => setDraft(e.target.value)} rows={1} maxLength={4000}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(draft); } }}
            placeholder="اكتب سؤالك… مثلاً: كم بعنا أمس؟" disabled={busy}
            className="max-h-40 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 text-sm outline-none" />
          <Button type="submit" icon="send" loading={busy} disabled={!draft.trim()} aria-label="إرسال">إرسال</Button>
        </form>
        <p className="mt-1.5 text-center text-xs text-faint">المساعد يقرأ البيانات فقط ولا يعدّل شيئاً. راجع الأرقام المهمة من صفحاتها قبل أي قرار.</p>
      </div>
    </div>
  );
}
