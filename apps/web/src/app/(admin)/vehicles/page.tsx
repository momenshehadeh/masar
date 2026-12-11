'use client';
import Link from 'next/link';
import { useState } from 'react';
import { ExpiryBadge, VehicleModal } from '@/components/hr';
import { Button, Card, EmptyState, ErrorBox, Loading, Money, PageHeader, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { monthStartISO, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { can } from '@/lib/roles';

export default function VehiclesPage() {
  const { user } = useAuth();
  const [from, setFrom] = useState(monthStartISO());
  const [to, setTo] = useState(todayISO());
  const [edit, setEdit] = useState<any>(null);
  const { data, error, loading, reload } = useApi<any[]>(`/vehicles${qs({ from, to })}`);
  const alerts = (data ?? []).filter((v) => v.is_active && [v.license_days, v.insurance_days].some((d) => d != null && Number(d) <= 30));

  return (
    <>
      <PageHeader title="السيارات" subtitle="تكلفة كل سيارة (وقود، صيانة، غيرها) مقابل مبيعاتها، ومواعيد الترخيص والتأمين" />
      <Card className="mb-4" bodyClass="grid gap-3 p-3 sm:grid-cols-2">
        <label className="text-xs text-muted">من<input type="date" className="input mt-1" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-xs text-muted">إلى<input type="date" className="input mt-1" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </Card>
      {alerts.length > 0 && (
        <div className="mb-4 rounded-lg border border-warn/40 bg-warn-soft p-3 text-sm text-warn">
          {alerts.length} سيارة ترخيصها أو تأمينها منتهٍ أو ينتهي خلال 30 يوم: {alerts.map((v) => v.name).join('، ')}
        </div>
      )}
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? <Card><EmptyState title="لا توجد سيارات" hint="أضف السيارات من «المستودعات والسيارات»" icon="truck" /></Card> : (
        <TableWrap tall>
          <table className="tbl">
            <thead><tr><th>السيارة</th><th>المندوب</th><th>الترخيص والتأمين</th><th className="n">وقود</th><th className="n">صيانة</th><th className="n">أخرى</th><th className="n">التكلفة</th><th className="n">المبيعات</th><th className="n">التكلفة/المبيعات</th><th className="n">كم</th><th /></tr></thead>
            <tbody>
              {data.map((v) => (
                <tr key={v.id} className={v.is_active ? '' : 'opacity-55'}>
                  <td>
                    <Link href={`/vehicles/${v.id}`} className="font-medium hover:text-brand-fg hover:underline">{v.name}</Link>
                    <div className="text-xs text-muted">{[v.vehicle_plate, [v.vehicle_make, v.vehicle_model].filter(Boolean).join(' '), v.vehicle_year].filter(Boolean).join(' · ') || '—'}</div>
                  </td>
                  <td>{v.rep_name ?? '—'}</td>
                  <td><div className="flex flex-col items-start gap-1"><ExpiryBadge days={v.license_days} label="ترخيص" /><ExpiryBadge days={v.insurance_days} label="تأمين" /></div></td>
                  <td className="n"><Money v={v.fuel} /></td>
                  <td className="n"><Money v={v.maintenance} /></td>
                  <td className="n"><Money v={v.other} /></td>
                  <td className="n font-semibold"><Money v={v.cost} /></td>
                  <td className="n"><Money v={v.sales} /></td>
                  <td className="n">{v.cost_pct == null ? '—' : <span className={`num ${Number(v.cost_pct) > 10 ? 'text-warn' : ''}`}>{v.cost_pct}%</span>}</td>
                  <td className="n">{v.km == null ? '—' : <span className="num">{Number(v.km).toLocaleString('en-US')}</span>}{v.cost_per_km && <div className="text-xs text-muted"><Money v={v.cost_per_km} />/كم</div>}</td>
                  <td>{can(user?.role, 'vehiclesEdit') && <Button size="sm" variant="ghost" onClick={() => setEdit(v)}>تعديل</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      ))}
      <p className="mt-3 text-xs text-muted">التكاليف من المصاريف المربوطة بالسيارة. سجّل قراءة العدّاد مع فاتورة الوقود لتظهر الكيلومترات وتكلفة الكيلو.</p>
      {edit && <VehicleModal v={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
    </>
  );
}
