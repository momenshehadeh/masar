'use client';
import Link from 'next/link';
import { useState } from 'react';
import { AdvanceModal, EmployeeModal } from '@/components/hr';
import { Badge, Button, Card, EmptyState, ErrorBox, Loading, Money, PageHeader, TableWrap } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { milliToStr, toMilli } from '@/lib/money';

export default function EmployeesPage() {
  const [modal, setModal] = useState<'new' | 'advance' | null>(null);
  const emps = useApi<any[]>('/employees?all=true');
  const advances = useApi<any[]>('/employee-advances');
  const active = (emps.data ?? []).filter((e) => e.is_active);
  const monthly = milliToStr(active.reduce((a, e) => a + toMilli(e.basic_salary) + toMilli(e.allowances), 0n));
  const owed = milliToStr(active.reduce((a, e) => a + toMilli(e.advance_balance), 0n));
  const reload = () => { emps.reload(); advances.reload(); };

  return (
    <>
      <PageHeader title="الموظفون والسلف" subtitle="بيانات الرواتب والضمان والعمولات، وسلف الموظفين"
        actions={<>
          <Button variant="secondary" icon="cash" onClick={() => setModal('advance')} disabled={!active.length}>سلفة</Button>
          <Button icon="plus" onClick={() => setModal('new')}>موظف جديد</Button>
        </>} />
      {emps.error && <ErrorBox message={emps.error} retry={emps.reload} />}
      {emps.loading && !emps.data ? <Loading /> : emps.data && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="card p-3"><div className="text-xs text-muted">الموظفون الفعّالون</div><span className="num text-lg font-bold">{active.length}</span></div>
            <div className="card p-3"><div className="text-xs text-muted">الرواتب الثابتة شهرياً</div><Money v={monthly} strong cur /></div>
            <div className="card p-3"><div className="text-xs text-muted">سلف لم تُسترد</div><Money v={owed} strong cur /></div>
          </div>
          {emps.data.length === 0 ? <Card><EmptyState title="لا يوجد موظفون بعد" icon="users" action={<Button icon="plus" onClick={() => setModal('new')}>موظف جديد</Button>} /></Card> : (
            <TableWrap>
              <table className="tbl">
                <thead><tr><th>الرقم</th><th>الاسم</th><th>المسمى</th><th className="n">الأساسي</th><th className="n">العلاوات</th><th className="n">العمولة</th><th>الضمان</th><th className="n">رصيد السلف</th></tr></thead>
                <tbody>
                  {emps.data.map((e) => (
                    <tr key={e.id} className={e.is_active ? '' : 'opacity-55'}>
                      <td><span className="num">{e.code}</span></td>
                      <td><Link href={`/employees/${e.id}`} className="font-medium hover:text-brand-fg hover:underline">{e.full_name}</Link>{e.username && <div className="text-xs text-muted">مستخدم: {e.username}</div>}{!e.is_active && <Badge className="ms-2">موقوف</Badge>}</td>
                      <td className="text-muted">{e.job_title ?? '—'}</td>
                      <td className="n"><Money v={e.basic_salary} /></td>
                      <td className="n"><Money v={e.allowances} /></td>
                      <td className="n">{Number(e.commission_pct) ? <span className="num">{Number(e.commission_pct)}%</span> : '—'}</td>
                      <td>{e.ssc_enrolled ? <Badge tone="ok">مشترك</Badge> : <Badge>غير مشترك</Badge>}</td>
                      <td className="n">{Number(e.advance_balance) ? <Money v={e.advance_balance} strong className="text-warn" /> : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          )}
          <Card title="آخر السلف" bodyClass="">
            {advances.data && advances.data.length === 0 ? <EmptyState title="لا توجد سلف" icon="cash" /> : (
              <TableWrap className="rounded-none border-0">
                <table className="tbl">
                  <thead><tr><th>الرقم</th><th>التاريخ</th><th>الموظف</th><th>من</th><th>ملاحظات</th><th className="n">المبلغ</th></tr></thead>
                  <tbody>
                    {advances.data?.map((a) => (
                      <tr key={a.id}>
                        <td><span className="num font-medium">{a.number}</span></td>
                        <td><span className="num text-muted">{fmtDate(a.given_at)}</span></td>
                        <td>{a.full_name}</td>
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
      {modal === 'new' && <EmployeeModal onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
      {modal === 'advance' && <AdvanceModal employees={emps.data ?? []} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
    </>
  );
}
