'use client';
import { useState } from 'react';
import { useToast } from './toast';
import { Button, Field, Modal, Money } from './ui';
import { errMsg, post } from '@/lib/api';
import { useApi } from '@/lib/hooks';

export interface MoneyAccountRow {
  id: string; kind: 'cash' | 'bank'; name: string; bank_name: string | null; account_no: string | null; iban: string | null;
  is_active: boolean; gl_code: string; balance: string;
}

export const MONEY_KIND: Record<string, string> = { cash: 'صندوق', bank: 'بنك' };

export const useMoneyAccounts = (enabled = true) => useApi<MoneyAccountRow[]>(enabled ? '/money-accounts' : null);

/** اختيار صندوق أو بنك (اختياري: الفارغ = الافتراضي) */
export function MoneySelect({ value, onChange, kinds = ['cash', 'bank'], label = 'من حساب', allowDefault = true, hint }:
  { value: string; onChange: (v: string) => void; kinds?: Array<'cash' | 'bank'>; label?: string; allowDefault?: boolean; hint?: React.ReactNode }) {
  const m = useMoneyAccounts();
  const list = (m.data ?? []).filter((x) => kinds.includes(x.kind));
  return (
    <Field label={label} hint={hint}>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{allowDefault ? 'الافتراضي' : 'اختر…'}</option>
        {list.map((x) => <option key={x.id} value={x.id}>{x.name} ({MONEY_KIND[x.kind]})</option>)}
      </select>
    </Field>
  );
}

/** إضافة صندوق أو حساب بنكي */
export function MoneyAccountModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ kind: 'bank', name: '', bankName: '', accountNo: '', iban: '' });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await post('/money-accounts', { kind: f.kind, name: f.name.trim(), bankName: f.bankName || null, accountNo: f.accountNo || null, iban: f.iban || null });
      toast.success('تمت الإضافة');
      onDone();
    } catch (e) { toast.error(errMsg(e)); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title="صندوق أو حساب بنكي جديد"
      footer={<><Button variant="secondary" onClick={onClose}>إلغاء</Button><Button loading={busy} disabled={!f.name.trim()} onClick={save}>حفظ</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="النوع">
          <select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            <option value="bank">حساب بنكي</option><option value="cash">صندوق نقدي</option>
          </select>
        </Field>
        <Field label="الاسم" required><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={f.kind === 'bank' ? 'مثلاً: البنك العربي - جاري' : 'مثلاً: صندوق فرع إربد'} /></Field>
        {f.kind === 'bank' && <>
          <Field label="اسم البنك"><input className="input" value={f.bankName} onChange={(e) => setF({ ...f, bankName: e.target.value })} /></Field>
          <Field label="رقم الحساب"><input className="input" dir="ltr" value={f.accountNo} onChange={(e) => setF({ ...f, accountNo: e.target.value })} /></Field>
          <Field label="IBAN" className="sm:col-span-2"><input className="input" dir="ltr" value={f.iban} onChange={(e) => setF({ ...f, iban: e.target.value })} /></Field>
        </>}
        <p className="text-xs text-muted sm:col-span-2">يُنشأ له حساب خاص في دليل الحسابات تلقائياً.</p>
      </div>
    </Modal>
  );
}

/** تحويل بين صندوق وبنك */
export function TransferModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const m = useMoneyAccounts();
  const [f, setF] = useState({ from: '', to: '', amount: '', reference: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const from = m.data?.find((x) => x.id === f.from);
  async function save() {
    setBusy(true);
    try {
      const r = await post('/money-transfers', { fromAccountId: f.from, toAccountId: f.to, amount: f.amount, reference: f.reference || null, notes: f.notes || null });
      toast.success(`تم التحويل ${r.number}`);
      onDone();
    } catch (e) { toast.error(errMsg(e)); setBusy(false); }
  }
  const opts = (m.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name} ({MONEY_KIND[x.kind]})</option>);
  return (
    <Modal open onClose={onClose} title="تحويل بين الحسابات"
      footer={<><Button variant="secondary" onClick={onClose}>إلغاء</Button><Button loading={busy} disabled={!f.from || !f.to || f.from === f.to || !f.amount} onClick={save}>تحويل</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="من" required hint={from && <>الرصيد <Money v={from.balance} cur /></>}>
          <select className="input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })}><option value="">اختر…</option>{opts}</select>
        </Field>
        <Field label="إلى" required>
          <select className="input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })}><option value="">اختر…</option>{opts}</select>
        </Field>
        <Field label="المبلغ (د.أ)" required><input className="input" dir="ltr" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="المرجع" hint="رقم إيصال الإيداع"><input className="input" dir="ltr" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
        <Field label="ملاحظات" className="sm:col-span-2"><input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}
