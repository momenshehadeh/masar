'use client';
import Link from 'next/link';
import { useState } from 'react';
import { MoneySelect } from '@/components/finance';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Loading, Modal, Money, PageHeader, TableWrap, Tabs } from '@/components/ui';
import { errMsg, post, qs } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { milliToStr, toMilli } from '@/lib/money';

const STATUS: Record<string, string> = { pending: 'معلّق', cleared: 'محصّل / مصروف', bounced: 'مرتد' };

function ActionModal({ ch, action, onClose, onDone }: { ch: any; action: 'clear' | 'bounce'; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [bank, setBank] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const incoming = ch.direction === 'in';
  async function save() {
    setBusy(true);
    try {
      await post(`/cheques/${ch.id}/action`, { action, moneyAccountId: bank || undefined, note: note || null });
      toast.success(action === 'clear' ? 'تم تسجيل التحصيل' : 'تم تسجيل الارتداد');
      onDone();
    } catch (e) { toast.error(errMsg(e)); setBusy(false); }
  }
  const title = action === 'clear' ? (incoming ? 'تحصيل شيك وارد' : 'صرف شيك صادر') : 'ارتداد شيك';
  return (
    <Modal open onClose={onClose} title={`${title} رقم ${ch.cheque_no}`}
      footer={<><Button variant="secondary" onClick={onClose}>إلغاء</Button>
        <Button variant={action === 'bounce' ? 'danger' : 'primary'} loading={busy} disabled={action === 'clear' ? !bank : !note.trim()} onClick={save}>تأكيد</Button></>}>
      <div className="space-y-4 text-sm">
        <div className="rounded-lg bg-surface-2 p-3">
          {incoming ? 'من العميل' : 'للمورد'} <b>{ch.party_name}</b> · <Money v={ch.amount} cur strong /> · يستحق <span className="num">{fmtDate(ch.due_date)}</span>
        </div>
        {action === 'clear' ? (
          <MoneySelect kinds={['bank']} allowDefault={false} label={incoming ? 'أُودع في البنك' : 'صُرف من البنك'} value={bank} onChange={setBank} />
        ) : (
          <>
            <Field label="سبب الارتداد" required><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثلاً: رصيد غير كافٍ" /></Field>
            <p className="text-xs text-muted">{incoming ? 'يرجع المبلغ ديناً على العميل في كشف حسابه.' : 'يرجع المبلغ مستحقاً للمورد في كشف حسابه.'}</p>
          </>
        )}
        {action === 'clear' && <Field label="ملاحظة"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
      </div>
    </Modal>
  );
}

export default function ChequesPage() {
  const [direction, setDirection] = useState<'in' | 'out'>('in');
  const [status, setStatus] = useState('pending');
  const [act, setAct] = useState<{ ch: any; action: 'clear' | 'bounce' } | null>(null);
  const summary = useApi<any>('/cheques-summary');
  const { data, error, loading, reload } = useApi<any[]>(`/cheques${qs({ direction, status })}`);
  const total = milliToStr((data ?? []).reduce((a, c) => a + toMilli(c.amount), 0n));
  const s = summary.data;

  return (
    <>
      <PageHeader title="دفتر الشيكات" subtitle="الشيكات الواردة من العملاء والصادرة للموردين حتى تحصيلها أو صرفها" />
      {s && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="card p-3"><div className="text-xs text-muted">وارد برسم التحصيل ({s.in_count})</div><Money v={s.in_pending} strong cur /></div>
          <div className={`card p-3 ${toMilli(s.in_due) > 0n ? 'border-warn/40' : ''}`}><div className="text-xs text-muted">وارد مستحق حتى اليوم</div><Money v={s.in_due} strong cur className={toMilli(s.in_due) > 0n ? 'text-warn' : ''} /></div>
          <div className="card p-3"><div className="text-xs text-muted">صادر لم يُصرف ({s.out_count})</div><Money v={s.out_pending} strong cur /></div>
          <div className={`card p-3 ${toMilli(s.out_due) > 0n ? 'border-bad/40' : ''}`}><div className="text-xs text-muted">صادر مستحق حتى اليوم</div><Money v={s.out_due} strong cur className={toMilli(s.out_due) > 0n ? 'text-bad' : ''} /></div>
        </div>
      )}
      <Tabs value={direction} onChange={setDirection} tabs={[{ key: 'in', label: 'شيكات واردة (من العملاء)' }, { key: 'out', label: 'شيكات صادرة (للموردين)' }]} />
      <div className="mb-4 flex flex-wrap gap-2">
        {['pending', 'cleared', 'bounced', ''].map((k) => (
          <button key={k} onClick={() => setStatus(k)} className={`rounded-full border px-3 py-1 text-xs ${status === k ? 'border-brand-fg bg-brand-soft text-brand-fg' : 'border-line text-muted'}`}>
            {k ? STATUS[k] : 'الكل'}
          </button>
        ))}
      </div>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? <Card><EmptyState title="لا توجد شيكات هنا" icon="book" /></Card> : (
        <TableWrap tall>
          <table className="tbl">
            <thead><tr><th>رقم الشيك</th><th>{direction === 'in' ? 'العميل' : 'المورد'}</th><th>البنك</th><th>الاستحقاق</th><th>السند</th><th className="n">المبلغ</th><th>الحالة</th><th /></tr></thead>
            <tbody>
              {data.map((c) => {
                const due = c.status === 'pending' && Number(c.days_to_due) <= 0;
                return (
                  <tr key={c.id}>
                    <td><span className="num font-medium">{c.cheque_no}</span></td>
                    <td>
                      <Link className="font-medium hover:text-brand-fg hover:underline" href={c.direction === 'in' ? `/customers/${c.customer_id}` : `/suppliers/${c.supplier_id}`}>{c.party_name}</Link>
                    </td>
                    <td className="text-muted">{c.bank_name ?? '—'}</td>
                    <td>
                      <span className={`num ${due ? 'font-semibold text-warn' : ''}`}>{fmtDate(c.due_date)}</span>
                      {c.status === 'pending' && <div className="text-xs text-muted">{Number(c.days_to_due) > 0 ? `بعد ${c.days_to_due} يوم` : Number(c.days_to_due) === 0 ? 'اليوم' : `متأخر ${-Number(c.days_to_due)} يوم`}</div>}
                    </td>
                    <td><span className="num text-muted">{c.source_number}</span></td>
                    <td className="n font-semibold"><Money v={c.amount} /></td>
                    <td>
                      {c.status === 'pending' ? <Badge tone={due ? 'warn' : 'info'}>معلّق</Badge>
                        : c.status === 'cleared' ? <Badge tone="ok" dot>{c.direction === 'in' ? 'محصّل' : 'مصروف'}{c.money_account_name ? ` · ${c.money_account_name}` : ''}</Badge>
                        : <Badge tone="bad">مرتد</Badge>}
                      {c.status_note && <div className="text-xs text-muted">{c.status_note}</div>}
                    </td>
                    <td className="whitespace-nowrap">
                      {c.status === 'pending' && <div className="flex gap-1">
                        <Button size="sm" onClick={() => setAct({ ch: c, action: 'clear' })}>{c.direction === 'in' ? 'تحصيل' : 'صرف'}</Button>
                        <Button size="sm" variant="ghost" onClick={() => setAct({ ch: c, action: 'bounce' })}>ارتداد</Button>
                      </div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr><td colSpan={5}>المجموع ({data.length} شيك)</td><td className="n"><Money v={total} /></td><td colSpan={2} /></tr></tfoot>
          </table>
        </TableWrap>
      ))}
      {act && <ActionModal ch={act.ch} action={act.action} onClose={() => setAct(null)} onDone={() => { setAct(null); reload(); summary.reload(); }} />}
    </>
  );
}
