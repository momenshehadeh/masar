'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '@/components/icons';
import { Button, cx, ErrorBox, Field, Loading, Money, Num } from '@/components/ui';
import { errMsg, post } from '@/lib/api';
import { uuid } from '@/lib/geo';
import { useApi } from '@/lib/hooks';
import { PAY_METHOD } from '@/lib/labels';
import { toMilli } from '@/lib/money';

export default function RepPaymentPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: c, error: cErr } = useApi<any>(`/customers/${id}`);
  const [f, setF] = useState({ amount: '', method: 'cash', chequeNo: '', chequeDueDate: '', bankName: '', notes: '' });
  const [clientUuid] = useState(uuid);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<any>(null);
  const valid = toMilli(f.amount) > 0n && (f.method !== 'cheque' || (f.chequeNo && f.chequeDueDate));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await post('/payments', {
        clientUuid, customerId: id, amount: f.amount, method: f.method, notes: f.notes || null, bankName: f.bankName || null,
        chequeNo: f.method === 'cheque' ? f.chequeNo : null, chequeDueDate: f.method === 'cheque' ? f.chequeDueDate : null,
      });
      setResult(r);
    } catch (err) { setError(errMsg(err)); } finally { setBusy(false); }
  }

  if (cErr) return <ErrorBox message={cErr} />;
  if (!c) return <Loading rows={4} />;
  if (result) {
    return (
      <div className="space-y-4 pt-4 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-ok text-white"><Icon name="check" size={32} /></div>
        <h1 className="text-xl font-bold">سند قبض <span className="num">{result.number}</span></h1>
        <div className="text-3xl font-bold"><Money v={result.amount} cur /></div>
        <p className="text-sm text-muted">{PAY_METHOD[result.method]} من {result.customer_name}</p>
        {result.allocations?.length > 0 && (
          <div className="card mx-auto max-w-sm p-3 text-sm">
            <div className="mb-1 text-xs text-muted">وُزّع على الفواتير</div>
            {result.allocations.map((a: any) => <div key={a.invoice_id} className="flex justify-between"><span className="num">{a.number}</span><Money v={a.amount} /></div>)}
          </div>
        )}
        <div className="flex flex-col gap-2">
          <Button size="lg" onClick={() => router.push(`/rep/customer/${id}`)}>العودة للعميل</Button>
          <Button size="lg" variant="secondary" onClick={() => router.push('/rep')}>خط السير</Button>
        </div>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <Link href={`/rep/customer/${id}`} className="inline-flex items-center gap-1 text-sm text-muted"><Icon name="chevronRight" size={16} /> {c.name}</Link>
      <h1 className="text-xl font-bold">تحصيل دفعة</h1>
      <div className="card flex items-center justify-between p-4">
        <span className="text-sm text-muted">رصيد العميل</span><Money v={c.balance} cur strong signed />
      </div>
      {error && <ErrorBox message={error} />}
      <section className="card space-y-4 p-4">
        <Field label="المبلغ (د.أ)" required>
          <input className="input h-14 text-2xl font-bold" dir="ltr" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^\d.]/g, '') })} placeholder="0.000" autoFocus />
        </Field>
        {toMilli(c.balance) > 0n && <button type="button" className="text-sm text-brand-fg" onClick={() => setF({ ...f, amount: c.balance })}>تحصيل كامل الرصيد (<Num>{c.balance}</Num>)</button>}
        <div>
          <div className="mb-1.5 text-sm font-medium">طريقة الدفع</div>
          <div className="grid grid-cols-3 gap-2">
            {Object.entries(PAY_METHOD).map(([k, v]) => (
              <button key={k} type="button" onClick={() => setF({ ...f, method: k })}
                className={cx('h-12 rounded-lg border text-sm font-semibold', f.method === k ? 'border-brand-fg bg-brand-soft text-brand-fg' : 'border-line-strong')}>{v}</button>
            ))}
          </div>
        </div>
        {f.method === 'cheque' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="رقم الشيك" required><input className="input h-12" dir="ltr" inputMode="numeric" value={f.chequeNo} onChange={(e) => setF({ ...f, chequeNo: e.target.value })} /></Field>
            <Field label="تاريخ الاستحقاق" required><input className="input h-12" type="date" value={f.chequeDueDate} onChange={(e) => setF({ ...f, chequeDueDate: e.target.value })} /></Field>
          </div>
        )}
        {f.method !== 'cash' && <Field label="البنك"><input className="input h-12" value={f.bankName} onChange={(e) => setF({ ...f, bankName: e.target.value })} /></Field>}
        <Field label="ملاحظات"><input className="input h-12" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} maxLength={500} /></Field>
      </section>
      <Button type="submit" size="xl" variant="success" className="w-full" icon="check" loading={busy} disabled={!valid}>تسجيل سند القبض</Button>
    </form>
  );
}
