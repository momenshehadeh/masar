'use client';
import { useState } from 'react';
import { MoneySelect } from './finance';
import { useToast } from './toast';
import { Badge, Button, Field, Modal } from './ui';
import { errMsg, patch, post } from '@/lib/api';
import { useApi } from '@/lib/hooks';

/** شارة انتهاء ترخيص أو تأمين: منتهٍ (أحمر)، خلال 30 يوم (برتقالي)، أو التاريخ */
export function ExpiryBadge({ days, label }: { days: number | null; label: string }) {
  if (days == null) return <Badge>{label}: غير مسجّل</Badge>;
  if (days < 0) return <Badge tone="bad">{label}: منتهٍ منذ {-days} يوم</Badge>;
  if (days <= 30) return <Badge tone="warn">{label}: باقي {days} يوم</Badge>;
  return <Badge tone="ok">{label}: باقي {days} يوم</Badge>;
}

export function VehicleModal({ v, onClose, onDone }: { v: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    vehiclePlate: v.vehicle_plate ?? '', vehicleMake: v.vehicle_make ?? '', vehicleModel: v.vehicle_model ?? '',
    vehicleYear: v.vehicle_year ? String(v.vehicle_year) : '', licenseExpiry: v.license_expiry ?? '', insuranceExpiry: v.insurance_expiry ?? '',
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  async function save() {
    setBusy(true);
    try {
      await patch(`/vehicles/${v.id}`, {
        vehiclePlate: f.vehiclePlate || null, vehicleMake: f.vehicleMake || null, vehicleModel: f.vehicleModel || null,
        vehicleYear: f.vehicleYear ? Number(f.vehicleYear) : null, licenseExpiry: f.licenseExpiry || null, insuranceExpiry: f.insuranceExpiry || null,
      });
      toast.success('تم حفظ بيانات السيارة');
      onDone();
    } catch (e) { toast.error(errMsg(e)); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title={`بيانات ${v.name}`}
      footer={<><Button variant="secondary" onClick={onClose}>إلغاء</Button><Button loading={busy} onClick={save}>حفظ</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="رقم اللوحة"><input className="input" dir="ltr" value={f.vehiclePlate} onChange={set('vehiclePlate')} /></Field>
        <Field label="سنة الصنع"><input className="input" dir="ltr" inputMode="numeric" value={f.vehicleYear} onChange={set('vehicleYear')} placeholder="2020" /></Field>
        <Field label="الشركة المصنّعة"><input className="input" value={f.vehicleMake} onChange={set('vehicleMake')} placeholder="مثلاً: تويوتا" /></Field>
        <Field label="الطراز"><input className="input" value={f.vehicleModel} onChange={set('vehicleModel')} placeholder="مثلاً: هايس" /></Field>
        <Field label="انتهاء الترخيص"><input className="input" type="date" value={f.licenseExpiry} onChange={set('licenseExpiry')} /></Field>
        <Field label="انتهاء التأمين"><input className="input" type="date" value={f.insuranceExpiry} onChange={set('insuranceExpiry')} /></Field>
      </div>
    </Modal>
  );
}

export function EmployeeModal({ e, onClose, onDone }: { e?: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const users = useApi<any[]>('/employees/linkable-users');
  const [f, setF] = useState({
    code: e?.code ?? '', fullName: e?.full_name ?? '', userId: e?.user_id ?? '', jobTitle: e?.job_title ?? '', phone: e?.phone ?? '',
    nationalId: e?.national_id ?? '', hireDate: e?.hire_date ?? '', basicSalary: e?.basic_salary ?? '', allowances: e?.allowances ?? '0',
    sscEnrolled: e?.ssc_enrolled ?? true, sscNumber: e?.ssc_number ?? '', commissionPct: e?.commission_pct ?? '0', incomeTax: e?.income_tax ?? '0',
    bankName: e?.bank_name ?? '', iban: e?.iban ?? '',
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (x: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: x.target.value });
  const userOptions = [...(e?.user_id ? [{ id: e.user_id, full_name: e.full_name, username: e.username }] : []), ...(users.data ?? [])];

  async function save() {
    setBusy(true);
    const body = {
      code: f.code, fullName: f.fullName, userId: f.userId || null, jobTitle: f.jobTitle || null, phone: f.phone || null,
      nationalId: f.nationalId || null, hireDate: f.hireDate || null, basicSalary: f.basicSalary || '0', allowances: f.allowances || '0',
      sscEnrolled: f.sscEnrolled, sscNumber: f.sscNumber || null, commissionPct: Number(f.commissionPct || 0), incomeTax: f.incomeTax || '0',
      bankName: f.bankName || null, iban: f.iban || null,
    };
    try {
      if (e) await patch(`/employees/${e.id}`, body); else await post('/employees', body);
      toast.success(e ? 'تم حفظ بيانات الموظف' : 'تمت إضافة الموظف');
      onDone();
    } catch (err) { toast.error(errMsg(err)); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title={e ? `تعديل ${e.full_name}` : 'موظف جديد'} wide
      footer={<><Button variant="secondary" onClick={onClose}>إلغاء</Button><Button loading={busy} disabled={!f.code || !f.fullName || f.basicSalary === ''} onClick={save}>حفظ</Button></>}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="الرقم الوظيفي" required><input className="input" dir="ltr" value={f.code} onChange={set('code')} placeholder="E001" /></Field>
        <Field label="الاسم" required className="sm:col-span-2"><input className="input" value={f.fullName} onChange={set('fullName')} /></Field>
        <Field label="المسمى الوظيفي"><input className="input" value={f.jobTitle} onChange={set('jobTitle')} placeholder="مندوب مبيعات" /></Field>
        <Field label="مستخدم النظام" hint="للمندوب: تُحسب عمولته من مبيعاته">
          <select className="input" value={f.userId} onChange={set('userId')}>
            <option value="">—</option>
            {userOptions.map((u) => <option key={u.id} value={u.id}>{u.full_name} ({u.username})</option>)}
          </select>
        </Field>
        <Field label="تاريخ التعيين"><input className="input" type="date" value={f.hireDate} onChange={set('hireDate')} /></Field>
        <Field label="الراتب الأساسي (د.أ)" required><input className="input" dir="ltr" inputMode="decimal" value={f.basicSalary} onChange={set('basicSalary')} /></Field>
        <Field label="العلاوات الثابتة (د.أ)" hint="مواصلات، سكن…"><input className="input" dir="ltr" inputMode="decimal" value={f.allowances} onChange={set('allowances')} /></Field>
        <Field label="عمولة المبيعات %" hint="من صافي مبيعات المندوب"><input className="input" dir="ltr" inputMode="decimal" value={f.commissionPct} onChange={set('commissionPct')} /></Field>
        <Field label="الضمان الاجتماعي">
          <select className="input" value={f.sscEnrolled ? '1' : '0'} onChange={(x) => setF({ ...f, sscEnrolled: x.target.value === '1' })}>
            <option value="1">مشترك (7.5% عليه، 14.25% على الشركة)</option>
            <option value="0">غير مشترك</option>
          </select>
        </Field>
        <Field label="رقم الضمان"><input className="input" dir="ltr" value={f.sscNumber} onChange={set('sscNumber')} /></Field>
        <Field label="ضريبة الدخل الشهرية (د.أ)"><input className="input" dir="ltr" inputMode="decimal" value={f.incomeTax} onChange={set('incomeTax')} /></Field>
        <Field label="الهاتف"><input className="input" dir="ltr" value={f.phone} onChange={set('phone')} /></Field>
        <Field label="الرقم الوطني"><input className="input" dir="ltr" value={f.nationalId} onChange={set('nationalId')} /></Field>
        <Field label="البنك"><input className="input" value={f.bankName} onChange={set('bankName')} /></Field>
        <Field label="IBAN" className="sm:col-span-3"><input className="input" dir="ltr" value={f.iban} onChange={set('iban')} /></Field>
      </div>
    </Modal>
  );
}

export function AdvanceModal({ employees, employeeId, onClose, onDone }: { employees: any[]; employeeId?: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ employeeId: employeeId ?? '', amount: '', moneyAccountId: '', notes: '' });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      const r = await post('/employee-advances', { employeeId: f.employeeId, amount: f.amount, moneyAccountId: f.moneyAccountId, notes: f.notes || null });
      toast.success(`تم تسجيل السلفة ${r.number}`);
      onDone();
    } catch (e) { toast.error(errMsg(e)); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title="سلفة لموظف"
      footer={<><Button variant="secondary" onClick={onClose}>إلغاء</Button><Button loading={busy} disabled={!f.employeeId || !f.amount || !f.moneyAccountId} onClick={save}>حفظ</Button></>}>
      <div className="space-y-4">
        <Field label="الموظف" required>
          <select className="input" value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })}>
            <option value="">اختر…</option>
            {employees.filter((e) => e.is_active).map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}
          </select>
        </Field>
        <Field label="المبلغ (د.أ)" required><input className="input" dir="ltr" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <MoneySelect label="دُفعت من" allowDefault={false} value={f.moneyAccountId} onChange={(v) => setF({ ...f, moneyAccountId: v })} />
        <Field label="ملاحظات"><input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        <p className="text-xs text-muted">تُخصم السلفة تلقائياً من راتب الموظف بأول مسيّر رواتب، وبتقدر تعدّل قيمة الخصم بالمسيّر.</p>
      </div>
    </Modal>
  );
}

export const PAYROLL_STATUS: Record<string, { label: string; tone: 'neutral' | 'info' | 'ok' }> = {
  draft: { label: 'مسودة', tone: 'neutral' },
  posted: { label: 'مرحّل، بانتظار الدفع', tone: 'info' },
  paid: { label: 'مدفوع', tone: 'ok' },
};
