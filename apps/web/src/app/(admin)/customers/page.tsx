'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge, Card, EmptyState, ErrorBox, LinkButton, Loading, Money, PageHeader, SearchInput, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useRegions, useReps } from '@/lib/data';
import { cmpMilli } from '@/lib/money';
import { useApi, useDebounced } from '@/lib/hooks';
import { DAYS } from '@/lib/labels';
import { can } from '@/lib/roles';

export default function CustomersPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [regionId, setRegionId] = useState('');
  const [repId, setRepId] = useState('');
  const s = useDebounced(search);
  const { data, error, loading, reload } = useApi<any[]>(`/customers${qs({ search: s, regionId, repId })}`);
  const regions = useRegions();
  const reps = useReps();

  return (
    <>
      <PageHeader title="العملاء" subtitle={data ? `${data.length} عميل` : undefined}
        actions={can(user?.role, 'customersEdit') && <LinkButton href="/customers/new" variant="primary" icon="plus">عميل جديد</LinkButton>} />
      <Card className="mb-4" bodyClass="grid gap-3 p-3 sm:grid-cols-[1fr_12rem_12rem]">
        <SearchInput value={search} onChange={setSearch} placeholder="الاسم أو الرمز أو الهاتف" />
        <select className="input" value={regionId} onChange={(e) => setRegionId(e.target.value)} aria-label="المنطقة">
          <option value="">كل المناطق</option>
          {regions.data?.map((r) => <option key={r.id} value={r.id}>{r.name} — {r.governorate}</option>)}
        </select>
        <select className="input" value={repId} onChange={(e) => setRepId(e.target.value)} aria-label="المندوب">
          <option value="">كل المندوبين</option>
          {reps.data?.map((r) => <option key={r.id} value={r.id}>{r.full_name}</option>)}
        </select>
      </Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (
        data.length === 0 ? <Card><EmptyState title="لا يوجد عملاء مطابقون" icon="users" /></Card> : (
          <TableWrap tall>
            <table className="tbl">
              <thead>
                <tr><th>الرمز</th><th>العميل</th><th>المنطقة</th><th>المندوب</th><th>أيام الزيارة</th><th className="n">الحد الائتماني</th><th className="n">الرصيد</th><th>الحالة</th></tr>
              </thead>
              <tbody>
                {data.map((c) => {
                  const over = cmpMilli(c.credit_limit, '0') > 0 && cmpMilli(c.balance, c.credit_limit) > 0;
                  return (
                    <tr key={c.id} className="clickable" onClick={() => router.push(`/customers/${c.id}`)}>
                      <td className="text-muted"><span className="num">{c.code}</span></td>
                      <td><div className="font-medium">{c.name}</div>{c.owner_name && <div className="text-xs text-muted">{c.owner_name}</div>}</td>
                      <td className="text-muted">{c.region_name ?? '—'}</td>
                      <td>{c.rep_name ?? <span className="text-faint">غير مخصص</span>}</td>
                      <td className="text-xs text-muted">{c.visit_days?.length === 7 ? 'يومياً' : c.visit_days?.map((d: number) => DAYS[d]).join('، ') || '—'}</td>
                      <td className="n">{cmpMilli(c.credit_limit, '0') > 0 ? <Money v={c.credit_limit} /> : <span className="text-xs text-muted">نقدي فقط</span>}</td>
                      <td className="n"><Money v={c.balance} signed className={over ? 'font-semibold text-bad' : ''} /></td>
                      <td>{c.is_active ? (over ? <Badge tone="bad">تجاوز الحد</Badge> : <Badge tone="ok" dot>فعّال</Badge>) : <Badge>موقوف</Badge>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
        )
      )}
    </>
  );
}
