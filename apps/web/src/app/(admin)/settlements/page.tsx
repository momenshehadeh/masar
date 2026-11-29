'use client';
import { useState } from 'react';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Loading, Money, PageHeader, TableWrap } from '@/components/ui';
import { errMsg, post } from '@/lib/api';
import { useReps } from '@/lib/data';
import { fmtDateTime, fmtInt } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { SOURCE_TYPE } from '@/lib/labels';
import { milliToStr, toMilli } from '@/lib/money';

export default function SettlementsPage() {
  const toast = useToast();
  const reps = useReps();
  const [repId, setRep] = useState('');
  const [counted, setCounted] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const preview = useApi<any>(repId ? `/settlements/preview/${repId}` : null);
  const history = useApi<any[]>('/settlements');
  const p = preview.data;
  const diff = p && counted !== '' ? toMilli(counted) - toMilli(p.expectedCash) : 0n;
  const needNote = diff !== 0n;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (needNote && !notes.trim()) { toast.error('يوجد فرق — اكتب ملاحظة توضح السبب'); return; }
    setBusy(true);
    try {
      const r = await post('/settlements', { repId, countedCash: counted, notes: notes.trim() || null });
      toast.success(`تمت التسوية ${r.number}${toMilli(r.difference) !== 0n ? ` — فرق ${r.difference} د.أ` : ''}`);
      setCounted(''); setNotes('');
      preview.reload(); history.reload();
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader title="تسويات نقدية المندوبين" subtitle="استلام النقد من المندوب ومطابقته مع المتوقع حسب الدفاتر" />
      <div className="grid gap-5 lg:grid-cols-[1fr_1.3fr]">
        <Card title="تسوية جديدة">
          <form onSubmit={submit} className="space-y-4">
            <Field label="المندوب" required>
              <select className="input" value={repId} onChange={(e) => { setRep(e.target.value); setCounted(''); setNotes(''); }} required>
                <option value="">اختر المندوب…</option>
                {reps.data?.map((r) => <option key={r.id} value={r.id}>{r.full_name}{r.van_name && !r.van_name.includes(r.full_name) ? ` — ${r.van_name}` : ''}</option>)}
              </select>
            </Field>
            {preview.error && <ErrorBox message={preview.error} />}
            {repId && preview.loading && <Loading rows={2} />}
            {p && !preview.loading && (
              <>
                <div className="rounded-lg bg-brand-soft p-4">
                  <div className="text-xs text-brand-fg">النقد المتوقع لدى {p.repName}</div>
                  <div className="mt-1 text-3xl font-bold"><Money v={p.expectedCash} cur /></div>
                  <div className="mt-1 text-xs text-muted">آخر تسوية: {p.lastSettlementAt ? <span className="num">{fmtDateTime(p.lastSettlementAt)}</span> : 'لا يوجد'}</div>
                </div>
                {p.breakdown.length > 0 && (
                  <table className="tbl rounded-lg border border-line">
                    <thead><tr><th>المصدر منذ آخر تسوية</th><th className="n">العدد</th><th className="n">وارد</th><th className="n">صادر</th></tr></thead>
                    <tbody>
                      {p.breakdown.map((b: any) => (
                        <tr key={b.source_type}><td>{SOURCE_TYPE[b.source_type] ?? b.source_type}</td><td className="n"><span className="num">{fmtInt(b.count)}</span></td><td className="n"><Money v={b.debit} /></td><td className="n"><Money v={b.credit} /></td></tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <Field label="النقد المعدود فعلياً (د.أ)" required>
                  <input className="input text-lg" dir="ltr" inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} required placeholder={p.expectedCash} />
                </Field>
                {counted !== '' && (
                  <div className={`rounded-lg p-3 text-sm ${diff === 0n ? 'bg-ok-soft text-ok' : diff < 0n ? 'bg-bad-soft text-bad' : 'bg-warn-soft text-warn'}`}>
                    {diff === 0n ? 'مطابق — لا يوجد فرق' : <>{diff < 0n ? 'عجز' : 'زيادة'} بقيمة <Money v={milliToStr(diff < 0n ? -diff : diff)} cur strong /></>}
                  </div>
                )}
                <Field label="ملاحظات" required={needNote} hint={needNote ? 'مطلوبة عند وجود فرق' : undefined}>
                  <textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
                </Field>
                <Button type="submit" size="lg" className="w-full" loading={busy} icon="check">تأكيد استلام النقد</Button>
              </>
            )}
          </form>
        </Card>
        <Card title="سجل التسويات" bodyClass="p-0">
          {history.error && <div className="p-4"><ErrorBox message={history.error} /></div>}
          {history.loading && !history.data ? <div className="p-4"><Loading /></div> : history.data && (history.data.length === 0 ? <EmptyState title="لا توجد تسويات بعد" icon="scale" /> : (
            <TableWrap className="max-h-[70dvh] rounded-none border-0">
              <table className="tbl">
                <thead><tr><th>الرقم</th><th>التاريخ</th><th>المندوب</th><th className="n">المتوقع</th><th className="n">المعدود</th><th className="n">الفرق</th><th>بواسطة</th></tr></thead>
                <tbody>
                  {history.data.map((s) => (
                    <tr key={s.id}>
                      <td><span className="num font-medium">{s.number}</span></td>
                      <td><span className="num text-muted">{fmtDateTime(s.settled_at)}</span></td>
                      <td className="whitespace-nowrap">{s.rep_name}</td>
                      <td className="n"><Money v={s.expected_cash} /></td>
                      <td className="n"><Money v={s.counted_cash} /></td>
                      <td className="n">{toMilli(s.difference) === 0n ? <Badge tone="ok">مطابق</Badge> : <span title={s.notes ?? ''}><Money v={s.difference} signed strong className={toMilli(s.difference) > 0n ? 'text-warn' : ''} /></span>}</td>
                      <td className="whitespace-nowrap text-xs text-muted">{s.settled_by_name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          ))}
        </Card>
      </div>
    </>
  );
}
