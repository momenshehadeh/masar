'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Loading, Modal, Money, PageHeader, TableWrap } from '@/components/ui';
import { Icon } from '@/components/icons';
import { errMsg, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { useApi } from '@/lib/hooks';

interface Check { key: string; level: 'ok' | 'warn' | 'info'; title: string; detail: string; link?: string; items?: Array<{ label: string; amount?: string }> }
const LEVEL = {
  ok: { icon: 'check', cls: 'bg-ok-soft text-ok' },
  warn: { icon: 'alert', cls: 'bg-warn-soft text-warn' },
  info: { icon: 'clock', cls: 'bg-info-soft text-info' },
} as const;

function SummaryGrid({ s }: { s: any }) {
  const cell = (label: string, v: string, tone = '') => (
    <div className="rounded-lg bg-surface-2 p-3"><div className="text-xs text-muted">{label}</div><Money v={v} strong className={tone} /></div>
  );
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      {cell('صافي المبيعات', s.netSales)}
      {cell('مجمل الربح', s.grossProfit)}
      {cell('المصاريف', s.expenses)}
      {cell('صافي الربح', s.netProfit, Number(s.netProfit) < 0 ? 'text-bad' : 'text-ok')}
      {cell('الذمم على العملاء', s.receivables)}
      {cell('النقد (صناديق ومندوبين)', s.cash)}
      {cell('البنوك', s.bank)}
      {cell('المستحق للموردين', s.payables)}
      <div className="rounded-lg bg-surface-2 p-3"><div className="text-xs text-muted">الحركات</div><span className="font-semibold"><span className="num">{s.entries}</span> قيد · <span className="num">{s.invoices}</span> فاتورة</span></div>
    </div>
  );
}

function ReopenModal({ month, label, onClose, onDone }: { month: string; label: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { await post('/closing/reopen', { month, reason }); toast.success(`أُعيد فتح ${label}`); onDone(); }
    catch (e) { toast.error(errMsg(e)); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title={`إعادة فتح ${label}`}
      footer={<><Button variant="secondary" onClick={onClose}>إلغاء</Button><Button variant="danger" loading={busy} disabled={reason.trim().length < 5} onClick={save}>إعادة الفتح</Button></>}>
      <div className="space-y-3 text-sm">
        <p>بعد إعادة الفتح يصير ممكن تسجيل وتعديل حركات بتاريخ هذا الشهر، وتتغير أرقامه. تُسجَّل العملية باسمك مع السبب.</p>
        <Field label="السبب" required><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="مثلاً: تسجيل فاتورة مورد متأخرة" /></Field>
      </div>
    </Modal>
  );
}

export default function ClosingPage() {
  const toast = useToast();
  const { user } = useAuth();
  const periods = useApi<any>('/closing/periods');
  const next = periods.data?.nextToClose as string | null | undefined;
  const check = useApi<any>(next ? `/closing/check?month=${next}` : null);
  const [ack, setAck] = useState(false);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [reopen, setReopen] = useState<{ month: string; label: string } | null>(null);

  const warns = (check.data?.checks ?? []).filter((c: Check) => c.level === 'warn').length;
  const lastClosed = periods.data?.history.find((h: any) => h.status === 'closed');
  const reload = () => { periods.reload(); check.reload(); setAck(false); setNotes(''); };

  async function close() {
    setBusy(true);
    try {
      await post('/closing/close', { month: next, notes: notes || null, acknowledge: ack });
      toast.success(`تم إقفال ${check.data.label}`);
      reload();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader title="الإقفال الشهري" subtitle="بعد إقفال الشهر لا تُقبل أي حركة بتاريخ داخله، فتبقى أرقامه وتقاريره ثابتة" />
      {periods.error && <ErrorBox message={periods.error} retry={periods.reload} />}
      {periods.loading && !periods.data ? <Loading /> : periods.data && (
        <div className="space-y-5">
          <div className="card flex flex-wrap items-center gap-3 p-4">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-brand-soft text-brand-fg"><Icon name="lock" size={20} /></span>
            <div className="flex-1">
              <div className="text-xs text-muted">الحسابات مقفلة حتى</div>
              <div className="text-lg font-bold">{periods.data.lockedUntil ? <span className="num">{fmtDate(periods.data.lockedUntil)}</span> : 'لا يوجد إقفال بعد'}</div>
            </div>
            {lastClosed && user?.role === 'owner' && (
              <Button size="sm" variant="ghost" onClick={() => setReopen({ month: lastClosed.month, label: lastClosed.label })}>إعادة فتح {lastClosed.label}</Button>
            )}
          </div>

          {next ? (
            <Card title={`إقفال ${periods.data.nextLabel}`} subtitle="راجع النقاط قبل الإقفال">
              {check.error && <ErrorBox message={check.error} retry={check.reload} />}
              {check.loading && !check.data ? <Loading /> : check.data && (
                <div className="space-y-5">
                  <ul className="space-y-2">
                    {check.data.checks.map((c: Check) => (
                      <li key={c.key} className="flex items-start gap-3 rounded-lg border border-line p-3">
                        <span className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full ${LEVEL[c.level].cls}`}><Icon name={LEVEL[c.level].icon} size={15} /></span>
                        <div className="min-w-0 flex-1">
                          <div className="font-medium">{c.title}</div>
                          <div className="text-sm text-muted">{c.detail}</div>
                          {c.items && (
                            <div className="mt-2 flex flex-wrap gap-2">
                              {c.items.map((i) => <span key={i.label} className="rounded bg-surface-2 px-2 py-1 text-xs">{i.label} · <Money v={i.amount ?? '0'} /></span>)}
                            </div>
                          )}
                        </div>
                        {c.link && c.level !== 'ok' && <Link href={c.link} className="shrink-0 text-xs text-brand-fg hover:underline">فتح ←</Link>}
                      </li>
                    ))}
                  </ul>
                  <div>
                    <div className="mb-2 text-sm font-semibold">ملخص {check.data.label}</div>
                    <SummaryGrid s={check.data.summary} />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                    <Field label="ملاحظات الإقفال"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="اختياري" /></Field>
                    <Button icon="lock" loading={busy} disabled={warns > 0 && !ack} onClick={close}>إقفال {check.data.label}</Button>
                  </div>
                  {warns > 0 && (
                    <label className="flex items-center gap-2 text-sm text-warn">
                      <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                      راجعت الملاحظات ({warns}) وبدي أقفل الشهر رغم ذلك
                    </label>
                  )}
                </div>
              )}
            </Card>
          ) : (
            <Card><EmptyState title="لا يوجد شهر جاهز للإقفال" hint="الشهر الحالي يُقفل بعد ما يخلص" icon="lock" /></Card>
          )}

          <Card title="سجل الإقفال" bodyClass="">
            {periods.data.history.length === 0 ? <EmptyState title="لم يُقفل أي شهر بعد" icon="lock" /> : (
              <TableWrap className="rounded-none border-0">
                <table className="tbl">
                  <thead><tr><th>الشهر</th><th>الحالة</th><th className="n">صافي المبيعات</th><th className="n">صافي الربح</th><th>أقفله</th><th>ملاحظات</th></tr></thead>
                  <tbody>
                    {periods.data.history.map((h: any, i: number) => (
                      <tr key={i} className={h.status === 'reopened' ? 'opacity-60' : ''}>
                        <td className="font-medium">{h.label}</td>
                        <td>
                          {h.status === 'closed' ? <Badge tone="ok" dot>مقفل</Badge> : <Badge tone="warn">أُعيد فتحه</Badge>}
                          {h.status === 'reopened' && <div className="mt-1 text-xs text-muted">{h.reopened_by_name} · <span className="num">{fmtDateTime(h.reopened_at)}</span><br />{h.reopen_reason}</div>}
                        </td>
                        <td className="n">{h.summary && <Money v={h.summary.netSales} />}</td>
                        <td className="n font-semibold">{h.summary && <Money v={h.summary.netProfit} signed />}</td>
                        <td className="text-muted">{h.closed_by_name}<div className="num text-xs">{fmtDateTime(h.closed_at)}</div></td>
                        <td className="text-muted">{h.notes ?? '—'}{h.summary?.warnings?.length > 0 && <div className="text-xs text-warn">أُقفل مع: {h.summary.warnings.join('، ')}</div>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </Card>
        </div>
      )}
      {reopen && <ReopenModal month={reopen.month} label={reopen.label} onClose={() => setReopen(null)} onDone={() => { setReopen(null); reload(); }} />}
    </>
  );
}
