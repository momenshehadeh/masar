'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { AdvanceModal, EmployeeModal, PAYROLL_STATUS } from '@/components/hr';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, EmptyState, ErrorBox, Loading, Money, PageHeader, TableWrap } from '@/components/ui';
import { errMsg, patch } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function EmployeePage() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const [modal, setModal] = useState<'edit' | 'advance' | null>(null);
  const { data, error, loading, reload } = useApi<any>(`/employees/${id}`);
  const e = data?.employee;

  async function toggle() {
    try { await patch(`/employees/${id}`, { isActive: !e.is_active }); reload(); } catch (x) { toast.error(errMsg(x)); }
  }
  const info = (l: string, v: React.ReactNode) => <div><div className="text-xs text-muted">{l}</div><div className="font-medium">{v || '—'}</div></div>;

  return (
    <>
      <PageHeader back="/employees" title={e ? e.full_name : 'الموظف'} subtitle={e && [e.code, e.job_title].filter(Boolean).join(' · ')}
        actions={e && <>
          <Button size="sm" variant="ghost" onClick={toggle}>{e.is_active ? 'إيقاف' : 'تفعيل'}</Button>
          <Button size="sm" variant="secondary" icon="cash" onClick={() => setModal('advance')} disabled={!e.is_active}>سلفة</Button>
          <Button size="sm" onClick={() => setModal('edit')}>تعديل</Button>
        </>} />
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (
        <div className="space-y-5">
          <Card>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {info('الراتب الأساسي', <Money v={e.basic_salary} cur />)}
              {info('العلاوات الثابتة', <Money v={e.allowances} cur />)}
              {info('عمولة المبيعات', Number(e.commission_pct) ? `${Number(e.commission_pct)}%` : '')}
              {info('رصيد السلف', <Money v={e.advance_balance} cur />)}
              {info('الضمان الاجتماعي', e.ssc_enrolled ? `مشترك${e.ssc_number ? ` · ${e.ssc_number}` : ''}` : 'غير مشترك')}
              {info('ضريبة الدخل الشهرية', <Money v={e.income_tax} cur />)}
              {info('تاريخ التعيين', e.hire_date && fmtDate(e.hire_date))}
              {info('مستخدم النظام', e.username)}
              {info('الهاتف', e.phone)}
              {info('الرقم الوطني', e.national_id)}
              {info('البنك', e.bank_name)}
              {info('IBAN', e.iban && <span className="num text-xs">{e.iban}</span>)}
            </div>
          </Card>
          <Card title="قسائم الراتب" bodyClass="">
            {data.payslips.length === 0 ? <EmptyState title="لا رواتب مسجلة بعد" icon="cash" /> : (
              <TableWrap className="rounded-none border-0">
                <table className="tbl">
                  <thead><tr><th>الشهر</th><th>الحالة</th><th className="n">الإجمالي</th><th className="n">العمولة</th><th className="n">الضمان</th><th className="n">السلفة</th><th className="n">خصومات</th><th className="n">الصافي</th></tr></thead>
                  <tbody>
                    {data.payslips.map((p: any) => (
                      <tr key={p.id}>
                        <td><Link href={`/payroll/${p.payroll_id}`} className="font-medium hover:text-brand-fg hover:underline">{p.label}</Link></td>
                        <td><Badge tone={PAYROLL_STATUS[p.status].tone}>{PAYROLL_STATUS[p.status].label}</Badge></td>
                        <td className="n"><Money v={p.gross} /></td>
                        <td className="n"><Money v={p.commission} /></td>
                        <td className="n"><Money v={p.ssc_employee} /></td>
                        <td className="n"><Money v={p.advance_deduction} /></td>
                        <td className="n"><Money v={p.deductions} /></td>
                        <td className="n font-semibold"><Money v={p.net} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </Card>
          <Card title="السلف" bodyClass="">
            {data.advances.length === 0 ? <EmptyState title="لا سلف" icon="cash" /> : (
              <TableWrap className="rounded-none border-0">
                <table className="tbl">
                  <thead><tr><th>الرقم</th><th>التاريخ</th><th>من</th><th>ملاحظات</th><th className="n">المبلغ</th></tr></thead>
                  <tbody>
                    {data.advances.map((a: any) => (
                      <tr key={a.id}>
                        <td><span className="num">{a.number}</span></td>
                        <td><span className="num text-muted">{fmtDate(a.given_at)}</span></td>
                        <td className="text-muted">{a.money_account_name}</td>
                        <td className="text-muted">{a.notes ?? '—'}</td>
                        <td className="n font-semibold"><Money v={a.amount} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </Card>
        </div>
      )}
      {modal === 'edit' && e && <EmployeeModal e={e} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
      {modal === 'advance' && e && <AdvanceModal employees={[e]} employeeId={e.id} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
    </>
  );
}
