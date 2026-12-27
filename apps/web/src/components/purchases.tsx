'use client';
import { useState } from 'react';
import { Combobox } from './combobox';
import { MoneySelect } from './finance';
import { useToast } from './toast';
import { Button, Field, Modal, Money } from './ui';
import { errMsg, patch, post } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { PAY_METHOD } from '@/lib/labels';

export interface SupplierRow {
  id: string; code: string; name: string; contact_name: string | null; phone: string | null; tax_number: string | null;
  address?: string | null; notes?: string | null; payment_terms_days: number; is_active: boolean; balance: string; last_purchase_at?: string | null;
}

export const useSuppliers = (enabled = true) => useApi<SupplierRow[]>(enabled ? '/suppliers?active=true' : null);

/** إنشاء مورد أو تعديله */
export function SupplierModal({ initial, onClose, onDone }: { initial?: SupplierRow; onClose: () => void; onDone: (s: SupplierRow) => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    code: initial?.code ?? '', name: initial?.name ?? '', contactName: initial?.contact_name ?? '', phone: initial?.phone ?? '',
    taxNumber: initial?.tax_number ?? '', address: initial?.address ?? '', paymentTermsDays: String(initial?.payment_terms_days ?? 30),
    notes: initial?.notes ?? '', openingBalance: '', isActive: initial?.is_active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  async function save() {
    setBusy(true);
    try {
      const body: any = {
        code: f.code.trim(), name: f.name.trim(), contactName: f.contactName || null, phone: f.phone || null, taxNumber: f.taxNumber || null,
        address: f.address || null, paymentTermsDays: Number(f.paymentTermsDays || 0), notes: f.notes || null, isActive: f.isActive,
      };
      if (!initial && f.openingBalance) body.openingBalance = f.openingBalance;
      const r = initial ? await patch(`/suppliers/${initial.id}`, body) : await post('/suppliers', body);
      toast.success(initial ? 'تم حفظ التعديلات' : `تم إنشاء المورد ${r.name}`);
      onDone(r);
    } catch (e) { toast.error(errMsg(e)); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title={initial ? `تعديل ${initial.name}` : 'مورد جديد'} wide
      footer={<><Button variant="secondary" onClick={onClose}>إلغاء</Button><Button loading={busy} disabled={!f.code.trim() || !f.name.trim()} onClick={save}>حفظ</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="رمز المورد" required><input className="input" dir="ltr" value={f.code} onChange={set('code')} placeholder="S001" /></Field>
        <Field label="اسم المورد" required><input className="input" value={f.name} onChange={set('name')} /></Field>
        <Field label="الشخص المسؤول"><input className="input" value={f.contactName} onChange={set('contactName')} /></Field>
        <Field label="الهاتف"><input className="input" dir="ltr" inputMode="tel" value={f.phone} onChange={set('phone')} /></Field>
        <Field label="الرقم الضريبي"><input className="input" dir="ltr" value={f.taxNumber} onChange={set('taxNumber')} /></Field>
        <Field label="مدة السداد (يوم)" hint="تاريخ استحقاق فاتورة الشراء = تاريخها + هذه المدة">
          <input className="input" dir="ltr" inputMode="numeric" value={f.paymentTermsDays} onChange={set('paymentTermsDays')} />
        </Field>
        <Field label="العنوان" className="sm:col-span-2"><input className="input" value={f.address} onChange={set('address')} /></Field>
        {!initial && (
          <Field label="رصيد افتتاحي (د.أ)" hint="ما عليكم لهذا المورد قبل بدء العمل على رصّتنا" className="sm:col-span-2">
            <input className="input" dir="ltr" inputMode="decimal" value={f.openingBalance} onChange={set('openingBalance')} placeholder="0.000" />
          </Field>
        )}
        <Field label="ملاحظات" className="sm:col-span-2"><input className="input" value={f.notes} onChange={set('notes')} /></Field>
        {initial && (
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} /> مورد فعّال
          </label>
        )}
      </div>
    </Modal>
  );
}

/** سند صرف لمورد: يُخصم من ذمته ويُطبّق على الفواتير الأقدم */
export function SupplierPayModal({ supplierId, onClose, onDone }: { supplierId?: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const suppliers = useSuppliers();
  const [f, setF] = useState({ supplierId: supplierId ?? '', amount: '', method: 'transfer', chequeNo: '', chequeDueDate: '', bankName: '', reference: '', notes: '', moneyAccountId: '' });
  const [busy, setBusy] = useState(false);
  const sup = suppliers.data?.find((s) => s.id === f.supplierId);
  async function save() {
    setBusy(true);
    try {
      const r = await post('/supplier-payments', {
        supplierId: f.supplierId, amount: f.amount, method: f.method, notes: f.notes || null, reference: f.reference || null,
        moneyAccountId: f.method !== 'cheque' && f.moneyAccountId ? f.moneyAccountId : null,
        chequeNo: f.method === 'cheque' ? f.chequeNo : null, chequeDueDate: f.method === 'cheque' ? f.chequeDueDate : null, bankName: f.bankName || null,
      });
      toast.success(`تم تسجيل سند الصرف ${r.number}`);
      onDone();
    } catch (e) { toast.error(errMsg(e)); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title="سند صرف لمورد"
      footer={<><Button variant="secondary" onClick={onClose}>إلغاء</Button><Button loading={busy} disabled={!f.supplierId || !f.amount} onClick={save}>حفظ السند</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="المورد" required className="sm:col-span-2" hint={sup && <>المستحق له حالياً <Money v={sup.balance} cur /></>}>
          <Combobox items={(suppliers.data ?? []).map((s) => ({ id: s.id, label: s.name, sub: s.code }))} value={f.supplierId} onChange={(id) => setF({ ...f, supplierId: id })} ariaLabel="المورد" />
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
        {f.method === 'cheque' && <Field label="البنك"><input className="input" value={f.bankName} onChange={(e) => setF({ ...f, bankName: e.target.value })} /></Field>}
        {f.method !== 'cheque' && <MoneySelect label={f.method === 'cash' ? 'من الصندوق' : 'من البنك'} kinds={f.method === 'cash' ? ['cash', 'bank'] : ['bank']}
          value={f.moneyAccountId} onChange={(v) => setF({ ...f, moneyAccountId: v })} />}
        <Field label="المرجع" hint="رقم الحوالة أو إيصال المورد"><input className="input" dir="ltr" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
        <Field label="ملاحظات" className="sm:col-span-2"><input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        <p className="text-xs text-muted sm:col-span-2">
          الشيك يُسجَّل في دفتر الشيكات حتى صرفه من البنك.
        </p>
      </div>
    </Modal>
  );
}
