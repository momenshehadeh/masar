'use client';
import { useState } from 'react';
import { Combobox } from '@/components/combobox';
import { MoneySelect } from '@/components/finance';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Loading, Modal, Money, PageHeader, TableWrap } from '@/components/ui';
import { errMsg, post, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useReps } from '@/lib/data';
import { fmtDate, fmtDateTime, todayISO } from '@/lib/format';
import { uuid } from '@/lib/geo';
import { useApi } from '@/lib/hooks';
import { PAY_METHOD } from '@/lib/labels';
import { milliToStr, toMilli } from '@/lib/money';
import { can } from '@/lib/roles';

function NewPayment({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const customers = useApi<any[]>(open ? '/customers' : null);
  const [f, setF] = useState({ customerId: '', amount: '', method: 'cash', chequeNo: '', chequeDueDate: '', bankName: '', notes: '', moneyAccountId: '' });
  const [key] = useState(uuid);
  const [busy, setBusy] = useState(false);
  const cust = customers.data?.find((c) => c.id === f.customerId);
  async function save() {
    setBusy(true);
    try {
      const r = await post('/payments', {
        clientUuid: key, customerId: f.customerId, amount: f.amount, method: f.method, notes: f.notes || null,
        moneyAccountId: f.method !== 'cheque' && f.moneyAccountId ? f.moneyAccountId : null,
        chequeNo: f.method === 'cheque' ? f.chequeNo : null, chequeDueDate: f.method === 'cheque' ? f.chequeDueDate : null, bankName: f.bankName || null,
      });
      toast.success(`تم تسجيل سند القبض ${r.number}`);
      onDone();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }
  return (
    <Modal open={open} onClose={onClose} title="سند قبض جديد"
      footer={<><Button variant="secondary" onClick={onClose}>إلغاء</Button><Button loading={busy} disabled={!f.customerId || !f.amount} onClick={save}>حفظ السند</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="العميل" required className="sm:col-span-2" hint={cust && <>الرصيد الحالي <Money v={cust.balance} cur /></>}>
          <Combobox items={(customers.data ?? []).map((c) => ({ id: c.id, label: c.name, sub: c.code }))} value={f.customerId} onChange={(id) => setF({ ...f, customerId: id })} />
        </Field>
        <Field label="المبلغ (د.أ)" required><input className="input" dir="ltr" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="طريقة الدفع">
          <select className="input" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
            {Object.entries(PAY_METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        {f.method === 'cheque' && <>
          <Field label="رقم الشيك" required><input className="input" dir="ltr" value={f.chequeNo} onChange={(e) => setF({ ...f, chequeNo: e.target.value })} /></Field>
          <Field label="تاريخ الاستحقاق" required><input className="input" type="date" value={f.chequeDueDate} onChange={(e) => setF({ ...f, chequeDueDate: e.target.value })} /></Field>
        </>}
        {f.method !== 'cheque' && <MoneySelect label={f.method === 'cash' ? 'إلى الصندوق' : 'إلى البنك'} kinds={f.method === 'cash' ? ['cash', 'bank'] : ['bank']}
          value={f.moneyAccountId} onChange={(v) => setF({ ...f, moneyAccountId: v })} />}
        {f.method === 'cheque' && <Field label="البنك"><input className="input" value={f.bankName} onChange={(e) => setF({ ...f, bankName: e.target.value })} /></Field>}
        <Field label="ملاحظات" className="sm:col-span-2"><input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        <p className="text-xs text-muted sm:col-span-2">يوزَّع المبلغ تلقائياً على الفواتير الآجلة الأقدم استحقاقاً.</p>
      </div>
    </Modal>
  );
}

export default function PaymentsPage() {
  const { user } = useAuth();
  const [from, setFrom] = useState(todayISO(-30));
  const [to, setTo] = useState(todayISO());
  const [repId, setRep] = useState('');
  const [method, setMethod] = useState('');
  const [open, setOpen] = useState(0);
  const reps = useReps();
  const { data, error, loading, reload } = useApi<any[]>(`/payments${qs({ from, to, repId, method })}`);
  const total = milliToStr((data ?? []).reduce((a, p) => a + toMilli(p.amount), 0n));

  return (
    <>
      <PageHeader title="التحصيل (سندات القبض)" subtitle="آخر 300 سند في الفترة"
        actions={can(user?.role, 'paymentsCreate') && <Button icon="plus" onClick={() => setOpen((x) => x + 1)}>سند قبض</Button>} />
      <Card className="mb-4" bodyClass="grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs text-muted">من<input type="date" className="input mt-1" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-xs text-muted">إلى<input type="date" className="input mt-1" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="text-xs text-muted">المحصّل
          <select className="input mt-1" value={repId} onChange={(e) => setRep(e.target.value)}><option value="">الكل</option>{reps.data?.map((r) => <option key={r.id} value={r.id}>{r.full_name}</option>)}</select>
        </label>
        <label className="text-xs text-muted">الطريقة
          <select className="input mt-1" value={method} onChange={(e) => setMethod(e.target.value)}><option value="">الكل</option>{Object.entries(PAY_METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
      </Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? <Card><EmptyState title="لا توجد سندات قبض" icon="cash" /></Card> : (
        <TableWrap tall>
          <table className="tbl">
            <thead><tr><th>الرقم</th><th>التاريخ</th><th>العميل</th><th>المحصّل</th><th>الطريقة</th><th>الشيك</th><th className="n">المبلغ</th></tr></thead>
            <tbody>
              {data.map((p) => (
                <tr key={p.id}>
                  <td><span className="num font-medium">{p.number}</span></td>
                  <td><span className="num text-muted">{fmtDateTime(p.received_at)}</span></td>
                  <td className="font-medium">{p.customer_name}</td>
                  <td className="text-muted">{p.rep_name}</td>
                  <td><Badge tone={p.method === 'cash' ? 'ok' : p.method === 'cheque' ? 'accent' : 'info'}>{PAY_METHOD[p.method]}</Badge></td>
                  <td className="text-xs">{p.cheque_no ? <><span className="num">{p.cheque_no}</span> · يستحق <span className="num">{fmtDate(p.cheque_due_date)}</span></> : '—'}</td>
                  <td className="n font-semibold"><Money v={p.amount} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={6}>المجموع ({data.length} سند)</td><td className="n"><Money v={total} /></td></tr></tfoot>
          </table>
        </TableWrap>
      ))}
      {open > 0 && <NewPayment key={open} open onClose={() => setOpen(0)} onDone={() => { setOpen(0); reload(); }} />}
    </>
  );
}
