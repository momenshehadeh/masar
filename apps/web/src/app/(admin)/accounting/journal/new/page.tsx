'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useToast } from '@/components/toast';
import { Button, Card, ErrorBox, Field, Money, PageHeader } from '@/components/ui';
import { errMsg, post } from '@/lib/api';
import { todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { milliToStr, toMilli } from '@/lib/money';

const RESTRICTED = new Set(['AR', 'INVENTORY', 'CASH_REPS', 'GST_OUTPUT']);
type L = { accountId: string; debit: string; credit: string; memo: string };
const blank = (): L => ({ accountId: '', debit: '', credit: '', memo: '' });

export default function ManualEntryPage() {
  const router = useRouter();
  const toast = useToast();
  const accounts = useApi<any[]>('/accounting/accounts');
  const [date, setDate] = useState(todayISO());
  const [description, setDesc] = useState('');
  const [lines, setLines] = useState<L[]>([blank(), blank()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dr = lines.reduce((a, l) => a + toMilli(l.debit), 0n);
  const cr = lines.reduce((a, l) => a + toMilli(l.credit), 0n);
  const balanced = dr === cr && dr > 0n;
  const upd = (i: number, p: Partial<L>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const usable = (accounts.data ?? []).filter((a) => !RESTRICTED.has(a.system_key));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!balanced) { setError('القيد غير متوازن'); return; }
    setError(null);
    setBusy(true);
    try {
      // التاريخ: منتصف اليوم بتوقيت عمّان
      const r = await post('/accounting/journal', {
        date: new Date(`${date}T12:00:00+03:00`).toISOString(), description,
        lines: lines.filter((l) => l.accountId && (toMilli(l.debit) > 0n || toMilli(l.credit) > 0n))
          .map((l) => ({ accountId: l.accountId, debit: l.debit || undefined, credit: l.credit || undefined, memo: l.memo || undefined })),
      });
      toast.success(`تم ترحيل القيد ${r.number}`);
      router.push('/accounting/journal');
    } catch (err) { setError(errMsg(err)); setBusy(false); }
  }

  return (
    <>
      <PageHeader title="قيد يدوي" back="/accounting/journal" subtitle="للمصاريف ورأس المال والتسويات. الذمم والمخزون ونقدية المندوبين وضريبة المخرجات تتحرك من المستندات فقط." />
      <form onSubmit={submit} className="space-y-5">
        {error && <ErrorBox message={error} />}
        <Card bodyClass="grid gap-4 p-4 sm:grid-cols-[12rem_1fr]">
          <Field label="التاريخ" required><input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} required /></Field>
          <Field label="البيان" required><input className="input" value={description} onChange={(e) => setDesc(e.target.value)} required minLength={3} placeholder="دفع إيجار المستودع لشهر تشرين الثاني" /></Field>
        </Card>
        <Card title="الأسطر" bodyClass="overflow-x-auto p-0">
          <table className="tbl">
            <thead><tr><th>الحساب</th><th className="n">مدين</th><th className="n">دائن</th><th>البيان</th><th></th></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td className="min-w-[14rem]">
                    <select className="input" value={l.accountId} onChange={(e) => upd(i, { accountId: e.target.value })} aria-label="الحساب">
                      <option value="">اختر الحساب…</option>
                      {usable.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}
                    </select>
                  </td>
                  <td className="n"><input className="input w-32" dir="ltr" inputMode="decimal" value={l.debit} aria-label="مدين" onChange={(e) => upd(i, { debit: e.target.value, credit: e.target.value ? '' : l.credit })} /></td>
                  <td className="n"><input className="input w-32" dir="ltr" inputMode="decimal" value={l.credit} aria-label="دائن" onChange={(e) => upd(i, { credit: e.target.value, debit: e.target.value ? '' : l.debit })} /></td>
                  <td><input className="input min-w-[10rem]" value={l.memo} onChange={(e) => upd(i, { memo: e.target.value })} aria-label="بيان السطر" /></td>
                  <td><Button type="button" variant="ghost" size="sm" icon="trash" aria-label="حذف" disabled={lines.length <= 2} onClick={() => setLines(lines.filter((_, j) => j !== i))} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td><Button type="button" size="sm" variant="secondary" icon="plus" onClick={() => setLines([...lines, blank()])}>سطر</Button></td>
                <td className="n"><Money v={milliToStr(dr)} /></td>
                <td className="n"><Money v={milliToStr(cr)} /></td>
                <td colSpan={2}>{balanced ? <span className="text-ok">✓ متوازن</span> : <span className="text-bad">غير متوازن — الفرق <Money v={milliToStr(dr - cr < 0n ? cr - dr : dr - cr)} /></span>}</td>
              </tr>
            </tfoot>
          </table>
        </Card>
        <div className="flex justify-end"><Button type="submit" size="lg" icon="check" loading={busy} disabled={!balanced}>ترحيل القيد</Button></div>
      </form>
    </>
  );
}
