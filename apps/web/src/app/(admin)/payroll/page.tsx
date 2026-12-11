'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PAYROLL_STATUS } from '@/components/hr';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Loading, Modal, Money, PageHeader, TableWrap } from '@/components/ui';
import { errMsg, post } from '@/lib/api';
import { todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function PayrollListPage() {
  const toast = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [busy, setBusy] = useState(false);
  const { data, error, loading, reload } = useApi<any[]>('/payrolls');

  async function create() {
    setBusy(true);
    try {
      const r = await post('/payrolls', { month });
      toast.success(`تم إعداد مسيّر ${r.payroll.label}`);
      router.push(`/payroll/${r.payroll.id}`);
    } catch (e) { toast.error(errMsg(e)); setBusy(false); }
  }

  return (
    <>
      <PageHeader title="الرواتب" subtitle="مسيّر رواتب شهري: الأساسي والعلاوات وعمولة المندوبين، والضمان الاجتماعي، وخصم السلف"
        actions={<Button icon="plus" onClick={() => setOpen(true)}>إعداد رواتب شهر</Button>} />
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? (
        <Card><EmptyState title="لم يُعدّ أي مسيّر بعد" hint="أضف الموظفين أولاً من «الموظفون والسلف»" icon="cash" action={<Button icon="plus" onClick={() => setOpen(true)}>إعداد رواتب شهر</Button>} /></Card>
      ) : (
        <TableWrap>
          <table className="tbl">
            <thead><tr><th>الشهر</th><th>الرقم</th><th>الحالة</th><th className="n">الموظفون</th><th className="n">الإجمالي</th><th className="n">الضمان (موظف + شركة)</th><th className="n">الصافي</th></tr></thead>
            <tbody>
              {data.map((p) => (
                <tr key={p.id}>
                  <td><Link href={`/payroll/${p.id}`} className="font-medium hover:text-brand-fg hover:underline">{p.label}</Link></td>
                  <td><span className="num text-muted">{p.number}</span></td>
                  <td><Badge tone={PAYROLL_STATUS[p.status].tone}>{PAYROLL_STATUS[p.status].label}</Badge></td>
                  <td className="n"><span className="num">{p.employees}</span></td>
                  <td className="n"><Money v={p.gross} /></td>
                  <td className="n"><Money v={p.ssc} /></td>
                  <td className="n font-semibold"><Money v={p.net} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      ))}
      {open && (
        <Modal open onClose={() => setOpen(false)} title="إعداد رواتب شهر"
          footer={<><Button variant="secondary" onClick={() => setOpen(false)}>إلغاء</Button><Button loading={busy} onClick={create}>إعداد</Button></>}>
          <div className="space-y-3 text-sm">
            <Field label="الشهر"><input className="input" type="month" max={todayISO().slice(0, 7)} value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
            <p className="text-muted">بيتجهّز سطر لكل موظف فعّال: الأساسي والعلاوات، وعمولة المندوب من صافي مبيعاته بالشهر، والضمان، وخصم السلف تلقائياً. بعدها بتقدر تعدّل الإضافي والخصومات قبل الترحيل.</p>
          </div>
        </Modal>
      )}
    </>
  );
}
