'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ResultCount, useColFilters } from '@/components/col-filter';
import { Badge, Card, EmptyState, ErrorBox, LinkButton, Loading, Money, PageHeader, SearchInput, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cmpMilli } from '@/lib/money';
import { useApi, useDebounced } from '@/lib/hooks';
import { DAYS } from '@/lib/labels';
import { can } from '@/lib/roles';

export default function CustomersPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const s = useDebounced(search);
  const { data, error, loading, reload } = useApi<any[]>(`/customers${qs({ search: s })}`);
  const over = (c: any) => cmpMilli(c.credit_limit, '0') > 0 && cmpMilli(c.balance, c.credit_limit) > 0;
  const flt = useColFilters(data, {
    code: (c) => c.code, name: (c) => `${c.name} ${c.owner_name ?? ''}`, region: (c) => c.region_name, rep: (c) => c.rep_name ?? 'غير مخصص',
    days: (c) => (c.visit_days?.length === 7 ? 'يومياً' : c.visit_days?.map((d: number) => DAYS[d]).join(' ')), limit: (c) => c.credit_limit, balance: (c) => c.balance,
    status: (c) => (c.is_active ? (over(c) ? 'تجاوز الحد' : 'فعّال') : 'موقوف'),
  });

  return (
    <>
      <PageHeader title="العملاء" subtitle={data ? `${data.length} عميل` : undefined}
        actions={can(user?.role, 'customersEdit') && <LinkButton href="/customers/new" variant="primary" icon="plus">عميل جديد</LinkButton>} />
      <Card className="mb-4" bodyClass="p-3">
        <SearchInput value={search} onChange={setSearch} placeholder="الاسم أو الرمز أو الهاتف" />
      </Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (
        data.length === 0 ? <Card><EmptyState title="لا يوجد عملاء مطابقون" icon="users" /></Card> : (<>
          <ResultCount shown={flt.rows.length} total={data.length} active={flt.active} clear={flt.clear} />
          <TableWrap tall>
            <table className="tbl">
              <thead>
                <tr>{flt.th('code', 'الرمز')}{flt.th('name', 'العميل')}{flt.th('region', 'المنطقة', { select: true })}{flt.th('rep', 'المندوب', { select: true })}{flt.th('days', 'أيام الزيارة')}{flt.th('limit', 'الحد الائتماني', { n: true })}{flt.th('balance', 'الرصيد', { n: true })}{flt.th('status', 'الحالة', { select: true })}</tr>
              </thead>
              <tbody>
                {flt.rows.map((c) => {
                  return (
                    <tr key={c.id} className="clickable" onClick={() => router.push(`/customers/${c.id}`)}>
                      <td className="text-muted"><span className="num">{c.code}</span></td>
                      <td><div className="font-medium">{c.name}</div>{c.owner_name && <div className="text-xs text-muted">{c.owner_name}</div>}</td>
                      <td className="text-muted">{c.region_name ?? '—'}</td>
                      <td>{c.rep_name ?? <span className="text-faint">غير مخصص</span>}</td>
                      <td className="text-xs text-muted">{c.visit_days?.length === 7 ? 'يومياً' : c.visit_days?.map((d: number) => DAYS[d]).join('، ') || '—'}</td>
                      <td className="n">{cmpMilli(c.credit_limit, '0') > 0 ? <Money v={c.credit_limit} /> : <span className="text-xs text-muted">نقدي فقط</span>}</td>
                      <td className="n"><Money v={c.balance} signed className={over(c) ? 'font-semibold text-bad' : ''} /></td>
                      <td>{c.is_active ? (over(c) ? <Badge tone="bad">تجاوز الحد</Badge> : <Badge tone="ok" dot>فعّال</Badge>) : <Badge>موقوف</Badge>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
        </>)
      )}
    </>
  );
}
