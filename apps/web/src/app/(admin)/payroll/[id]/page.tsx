'use client';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { MoneySelect } from '@/components/finance';
import { PAYROLL_STATUS } from '@/components/hr';
import { useToast } from '@/components/toast';
import { Badge, Button, ErrorBox, Field, Loading, Modal, Money, PageHeader, TableWrap } from '@/components/ui';
import { del, errMsg, patch, post } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useApi } from '@/lib/hooks';

function LineModal({ payrollId, l, onClose, onDone }: { payrollId: string; l: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ commission: l.commission, additions: l.additions, deductions: l.deductions, advanceDeduction: l.advance_deduction, incomeTax: l.income_tax, notes: l.notes ?? '' });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  async function save() {
    setBusy(true);
    try {
      await patch(`/payrolls/${payrollId}/lines/${l.id}`, {
        commission: f.commission || '0', additions: f.additions || '0', deductions: f.deductions || '0',
        advanceDeduction: f.advanceDeduction || '0', incomeTax: f.incomeTax || '0', notes: f.notes || null,
      });
      onDone();
    } catch (e) { toast.error(errMsg(e)); setBusy(false); }
  }
  const num = (k: keyof typeof f, label: string, hint?: string) => (
    <Field label={label} hint={hint}><input className="input" dir="ltr" inputMode="decimal" value={f[k]} onChange={set(k)} /></Field>
  );
  return (
    <Modal open onClose={onClose} title={`راتب ${l.full_name}`}
      footer={<><Button variant="secondary" onClick={onClose}>إلغاء</Button><Button loading={busy} onClick={save}>حفظ</Button></>}>
      <div className="space-y-4">
        <div className="rounded-lg bg-surface-2 p-3 text-sm">الأساسي <Money v={l.basic} /> · العلاوات <Money v={l.allowances} /> · الضمان عليه <Money v={l.ssc_employee} /></div>
        <div className="grid gap-4 sm:grid-cols-2">
          {num('commission', 'العمولة', Number(l.sales_base) ? `من صافي مبيعات ${Number(l.sales_base).toLocaleString('en-US')} د.أ` : undefined)}
          {num('additions', 'إضافي ومكافآت')}
          {num('deductions', 'خصومات', 'غياب، جزاءات')}
          {num('advanceDeduction', 'خصم السلفة')}
          {num('incomeTax', 'ضريبة الدخل')}
          <Field label="ملاحظات"><input className="input" value={f.notes} onChange={set('notes')} /></Field>
        </div>
      </div>
    </Modal>
  );
}

export default function PayrollPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<any>(`/payrolls/${id}`);
  const [line, setLine] = useState<any>(null);
  const [modal, setModal] = useState<'post' | 'pay' | 'delete' | null>(null);
  const [money, setMoney] = useState('');
  const [busy, setBusy] = useState(false);
  const p = data?.payroll;
  const t = data?.totals;

  async function act(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try { await fn(); toast.success(ok); setModal(null); reload(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader back="/payroll" title={p ? `رواتب ${p.label}` : 'مسيّر الرواتب'}
        subtitle={p && <>{p.number} · <Badge tone={PAYROLL_STATUS[p.status].tone}>{PAYROLL_STATUS[p.status].label}</Badge>{p.paid_at && <> · دُفعت من {p.money_account_name} <span className="num">{fmtDateTime(p.paid_at)}</span></>}</>}
        actions={p && <>
          <Button size="sm" variant="secondary" icon="print" onClick={() => window.print()}>طباعة</Button>
          {p.status === 'draft' && <Button size="sm" variant="ghost" onClick={() => setModal('delete')}>حذف المسودة</Button>}
          {p.status === 'draft' && <Button size="sm" onClick={() => setModal('post')}>ترحيل</Button>}
          {p.status === 'posted' && <Button size="sm" icon="cash" onClick={() => setModal('pay')}>دفع الرواتب</Button>}
        </>} />
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <div className="card p-3"><div className="text-xs text-muted">إجمالي الرواتب</div><Money v={t.gross} strong cur /></div>
            <div className="card p-3"><div className="text-xs text-muted">الضمان على الموظفين</div><Money v={t.ssc_employee} strong cur /></div>
            <div className="card p-3"><div className="text-xs text-muted">الضمان على الشركة</div><Money v={t.ssc_employer} strong cur /></div>
            <div className="card p-3"><div className="text-xs text-muted">سلف مخصومة</div><Money v={t.advance_deduction} strong cur /></div>
            <div className="card p-3"><div className="text-xs text-muted">الصافي للدفع</div><Money v={t.net} strong cur className="text-brand-fg" /></div>
          </div>
          {p.status === 'draft' && <p className="text-sm text-muted">اضغط على أي موظف لتعديل الإضافي والخصومات والعمولة. بعد الترحيل ما بيتعدّل المسيّر.</p>}
          <TableWrap>
            <table className="tbl">
              <thead><tr><th>الموظف</th><th className="n">الأساسي</th><th className="n">العلاوات</th><th className="n">العمولة</th><th className="n">إضافي</th><th className="n">الإجمالي</th><th className="n">الضمان</th><th className="n">ضريبة</th><th className="n">سلفة</th><th className="n">خصومات</th><th className="n">الصافي</th></tr></thead>
              <tbody>
                {data.lines.map((l: any) => (
                  <tr key={l.id} className={p.status === 'draft' ? 'cursor-pointer hover:bg-surface-2' : ''} onClick={() => p.status === 'draft' && setLine(l)}>
                    <td><div className="font-medium">{l.full_name}</div><div className="text-xs text-muted">{[l.code, l.job_title].filter(Boolean).join(' · ')}</div>{l.notes && <div className="text-xs text-muted">{l.notes}</div>}</td>
                    <td className="n"><Money v={l.basic} /></td>
                    <td className="n"><Money v={l.allowances} /></td>
                    <td className="n">{Number(l.commission) ? <Money v={l.commission} /> : '—'}</td>
                    <td className="n">{Number(l.additions) ? <Money v={l.additions} /> : '—'}</td>
                    <td className="n font-medium"><Money v={l.gross} /></td>
                    <td className="n"><Money v={l.ssc_employee} /></td>
                    <td className="n">{Number(l.income_tax) ? <Money v={l.income_tax} /> : '—'}</td>
                    <td className="n">{Number(l.advance_deduction) ? <Money v={l.advance_deduction} /> : '—'}</td>
                    <td className="n">{Number(l.deductions) ? <Money v={l.deductions} /> : '—'}</td>
                    <td className="n font-semibold"><Money v={l.net} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr>
                <td>المجموع</td><td className="n"><Money v={t.basic} /></td><td className="n"><Money v={t.allowances} /></td><td className="n"><Money v={t.commission} /></td>
                <td className="n"><Money v={t.additions} /></td><td className="n"><Money v={t.gross} /></td><td className="n"><Money v={t.ssc_employee} /></td>
                <td className="n"><Money v={t.income_tax} /></td><td className="n"><Money v={t.advance_deduction} /></td><td className="n"><Money v={t.deductions} /></td><td className="n"><Money v={t.net} /></td>
              </tr></tfoot>
            </table>
          </TableWrap>
        </div>
      )}
      {line && <LineModal payrollId={id} l={line} onClose={() => setLine(null)} onDone={() => { setLine(null); reload(); }} />}
      {modal === 'post' && t && (
        <Modal open onClose={() => setModal(null)} title={`ترحيل رواتب ${p.label}`}
          footer={<><Button variant="secondary" onClick={() => setModal(null)}>إلغاء</Button><Button loading={busy} onClick={() => act(() => post(`/payrolls/${id}/post`, {}), 'تم ترحيل الرواتب')}>ترحيل</Button></>}>
          <div className="space-y-2 text-sm">
            <p>بينسجل قيد الرواتب بمصاريف الشهر: الرواتب <Money v={t.gross} />، وحصة الشركة من الضمان <Money v={t.ssc_employer} />.</p>
            <p>الصافي <Money v={t.net} strong /> بيصير «رواتب مستحقة» لحد ما تدفعها، والضمان المستحق <Money v={(Number(t.ssc_employee) + Number(t.ssc_employer)).toFixed(3)} /> بيضل لحد ما تدفعه للمؤسسة.</p>
            <p className="text-warn">بعد الترحيل ما بيتعدّل المسيّر.</p>
          </div>
        </Modal>
      )}
      {modal === 'pay' && t && (
        <Modal open onClose={() => setModal(null)} title={`دفع رواتب ${p.label}`}
          footer={<><Button variant="secondary" onClick={() => setModal(null)}>إلغاء</Button><Button loading={busy} disabled={!money} onClick={() => act(() => post(`/payrolls/${id}/pay`, { moneyAccountId: money }), 'تم تسجيل دفع الرواتب')}>تأكيد الدفع</Button></>}>
          <div className="space-y-4 text-sm">
            <p>صافي الرواتب: <Money v={t.net} strong cur /></p>
            <MoneySelect label="دُفعت من" allowDefault={false} value={money} onChange={setMoney} />
          </div>
        </Modal>
      )}
      {modal === 'delete' && (
        <Modal open onClose={() => setModal(null)} title="حذف المسودة"
          footer={<><Button variant="secondary" onClick={() => setModal(null)}>رجوع</Button><Button variant="danger" loading={busy} onClick={async () => { setBusy(true); try { await del(`/payrolls/${id}`); router.push('/payroll'); } catch (e) { toast.error(errMsg(e)); setBusy(false); } }}>حذف</Button></>}>
          <p className="text-sm">بتنحذف المسودة وبتقدر تعيد إعدادها من جديد (مثلاً بعد تعديل رواتب الموظفين).</p>
        </Modal>
      )}
    </>
  );
}
