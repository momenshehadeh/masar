'use client';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { ExpiryBadge, VehicleModal } from '@/components/hr';
import { Badge, Button, Card, EmptyState, ErrorBox, Loading, Money, PageHeader, TableWrap } from '@/components/ui';
import { fileUrl, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { can } from '@/lib/roles';

const AR_MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];

export default function VehiclePage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [edit, setEdit] = useState(false);
  const { data, error, loading, reload } = useApi<any>(`/vehicles/${id}${qs({ from, to })}`);
  const v = data?.vehicle;
  const max = Math.max(1, ...(data?.months ?? []).flatMap((m: any) => [Number(m.cost), Number(m.sales)]));

  return (
    <>
      <PageHeader back="/vehicles" title={v ? v.name : 'السيارة'}
        subtitle={v && [v.vehicle_plate, [v.vehicle_make, v.vehicle_model].filter(Boolean).join(' '), v.vehicle_year, v.rep_name].filter(Boolean).join(' · ')}
        actions={v && can(user?.role, 'vehiclesEdit') && <Button size="sm" variant="secondary" onClick={() => setEdit(true)}>تعديل البيانات</Button>} />
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2"><ExpiryBadge days={v.license_days} label="الترخيص" /><ExpiryBadge days={v.insurance_days} label="التأمين" /></div>
          <Card title="آخر 6 أشهر" subtitle="التكلفة مقابل المبيعات">
            <div className="space-y-3">
              {data.months.map((m: any) => (
                <div key={m.month} className="grid grid-cols-[7rem_1fr] items-center gap-3 text-sm">
                  <div className="text-muted">{AR_MONTHS[Number(m.month.slice(5)) - 1]} {m.month.slice(0, 4)}</div>
                  <div className="space-y-1">
                    <div className="flex items-center gap-2"><div className="h-2.5 rounded bg-accent" style={{ width: `${(Number(m.cost) / max) * 100}%`, minWidth: 2 }} /><span className="text-xs">تكلفة <Money v={m.cost} /></span></div>
                    <div className="flex items-center gap-2"><div className="h-2.5 rounded bg-brand" style={{ width: `${(Number(m.sales) / max) * 100}%`, minWidth: 2 }} /><span className="text-xs">مبيعات <Money v={m.sales} /></span></div>
                  </div>
                </div>
              ))}
            </div>
          </Card>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {[['وقود', v.fuel], ['صيانة', v.maintenance], ['أخرى', v.other], ['مجموع التكلفة', v.cost], ['المبيعات', v.sales]].map(([l, x]) => (
              <div key={l} className="card p-3"><div className="text-xs text-muted">{l}</div><Money v={x} strong cur /></div>
            ))}
          </div>
          <Card title="مصاريف السيارة" bodyClass=""
            actions={<div className="no-print flex flex-wrap items-center gap-2 text-xs">
              <label className="flex items-center gap-1">من <input type="date" className="input h-8 min-h-0 w-36 py-1" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
              <label className="flex items-center gap-1">إلى <input type="date" className="input h-8 min-h-0 w-36 py-1" value={to} onChange={(e) => setTo(e.target.value)} /></label>
            </div>}>
            {data.expenses.length === 0 ? <EmptyState title="لا مصاريف مسجلة لهذه السيارة" hint="من «المصاريف» اختر السيارة عند تسجيل الوقود أو الصيانة" icon="invoice" /> : (
              <TableWrap className="rounded-none border-0">
                <table className="tbl">
                  <thead><tr><th>الرقم</th><th>التاريخ</th><th>التصنيف</th><th>المدفوع له</th><th className="n">العدّاد</th><th className="n">المبلغ</th><th /></tr></thead>
                  <tbody>
                    {data.expenses.map((e: any) => (
                      <tr key={e.id}>
                        <td><span className="num font-medium">{e.number}</span></td>
                        <td><span className="num text-muted">{fmtDate(e.expense_date)}</span></td>
                        <td><Badge>{e.category}</Badge></td>
                        <td>{e.payee ?? '—'}{e.notes && <div className="text-xs text-muted">{e.notes}</div>}</td>
                        <td className="n">{e.odometer == null ? '—' : <span className="num">{Number(e.odometer).toLocaleString('en-US')}</span>}</td>
                        <td className="n font-semibold"><Money v={e.amount} /></td>
                        <td>{e.attachment_url && <a href={fileUrl(e.attachment_url)} target="_blank" rel="noopener" className="text-xs text-brand-fg">الفاتورة</a>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </Card>
        </div>
      )}
      {edit && v && <VehicleModal v={v} onClose={() => setEdit(false)} onDone={() => { setEdit(false); reload(); }} />}
    </>
  );
}
