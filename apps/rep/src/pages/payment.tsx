import { useState } from 'react';
import { Icon } from '@/components/icons';
import { Button, cx, EmptyState, ErrorBox, Field, Money, Num } from '@/components/ui';
import { PAY_METHOD } from '@/lib/labels';
import { milliToStr, toMilli } from '@/lib/money';
import { navigate } from '../lib/router';
import { useStore } from '../lib/store';

export function PaymentPage({ id }: { id: string }) {
  const { view, addDoc } = useStore();
  const c = view?.byCustomer.get(id);
  const [f, setF] = useState({ amount: '', method: 'cash', chequeNo: '', chequeDueDate: '', bankName: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!c) return <EmptyState title="العميل غير موجود" icon="users" />;
  const valid = toMilli(f.amount) > 0n && (f.method !== 'cheque' || (f.chequeNo && f.chequeDueDate));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const amount = milliToStr(toMilli(f.amount));
      const d = await addDoc({
        type: 'payment', customerId: c!.id, customerName: c!.name,
        payload: {
          customerId: c!.id, amount, method: f.method, notes: f.notes || null, bankName: f.bankName || null,
          chequeNo: f.method === 'cheque' ? f.chequeNo : null, chequeDueDate: f.method === 'cheque' ? f.chequeDueDate : null,
        },
        view: { amount, method: f.method },
      });
      navigate(`/doc/${d.localId}?new=1`, { replace: true });
    } catch (err) { setError((err as Error).message); setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <a href={`#/c/${id}`} className="inline-flex items-center gap-1 text-sm text-muted"><Icon name="chevronRight" size={16} /> {c.name}</a>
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
