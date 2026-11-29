'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Badge, Card, EmptyState, ErrorBox, LinkButton, Loading, Money, PageHeader, Num, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtJOD } from '@/lib/format';
import { mapsUrl } from '@/lib/geo';
import { useApi } from '@/lib/hooks';
import { DAYS, SOURCE_TYPE } from '@/lib/labels';
import { can } from '@/lib/roles';

function srcLink(t: string, id: string) {
  if (t === 'invoice') return `/invoices/${id}`;
  if (t === 'return' || t === 'damage') return `/returns/${id}`;
  return null;
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-0.5 text-sm font-medium">{children || '—'}</div>
    </div>
  );
}

export default function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const c = useApi<any>(`/customers/${id}`);
  const st = useApi<any>(`/customers/${id}/statement${qs({ from, to })}`);
  const cu = c.data;

  return (
    <>
      <PageHeader back="/customers" title={cu ? cu.name : 'العميل'} subtitle={cu && <><Num>{cu.code}</Num>{cu.region_name && ` · ${cu.region_name}`}</>}
        actions={<>
          {cu?.lat && <LinkButton href={mapsUrl(cu.lat, cu.lng)} target="_blank" rel="noopener" icon="map" size="sm">الخريطة</LinkButton>}
          {can(user?.role, 'customersEdit') && <LinkButton href={`/customers/${id}/edit`} icon="edit" size="sm">تعديل</LinkButton>}
          <button className="no-print inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-xs" onClick={() => window.print()}>طباعة الكشف</button>
        </>} />
      {c.error && <ErrorBox message={c.error} />}
      {c.loading && !cu && <Loading rows={3} />}
      {cu && (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="card p-4">
              <div className="text-xs text-muted">الرصيد الحالي</div>
              <div className="mt-1 text-2xl font-bold"><Money v={cu.balance} cur signed /></div>
            </div>
            <div className="card p-4">
              <div className="text-xs text-muted">الحد الائتماني</div>
              <div className="mt-1 text-2xl font-bold">{Number(cu.credit_limit) > 0 ? <Money v={cu.credit_limit} cur /> : <span className="text-base">نقدي فقط</span>}</div>
            </div>
            <div className="card p-4">
              <div className="text-xs text-muted">مدة السداد</div>
              <div className="mt-1 text-2xl font-bold"><Num>{cu.payment_terms_days}</Num> <span className="text-sm font-normal text-muted">يوم</span></div>
            </div>
          </div>
          <Card title="البيانات" className="no-print" bodyClass="grid grid-cols-2 gap-4 p-4 md:grid-cols-4">
            <Info label="المالك">{cu.owner_name}</Info>
            <Info label="الهاتف">{cu.phone && <a href={`tel:${cu.phone}`} className="num text-brand-fg">{cu.phone}</a>}</Info>
            <Info label="الرقم الضريبي">{cu.tax_number && <Num>{cu.tax_number}</Num>}</Info>
            <Info label="التصنيف">{cu.category}</Info>
            <Info label="المندوب">{cu.rep_name}</Info>
            <Info label="قائمة الأسعار">{cu.price_list_name ?? 'الافتراضية'}</Info>
            <Info label="أيام الزيارة">{cu.visit_days?.map((d: number) => DAYS[d]).join('، ')}</Info>
            <Info label="الحالة">{cu.is_active ? <Badge tone="ok" dot>فعّال</Badge> : <Badge>موقوف</Badge>}</Info>
            <Info label="العنوان">{cu.address}</Info>
            <Info label="الموقع">{cu.lat ? <Num>{cu.lat}, {cu.lng}</Num> : <span className="text-warn">غير محدد</span>}</Info>
          </Card>

          <Card title="كشف حساب" subtitle={`${cu.name} — الرصيد ${fmtJOD(cu.balance)}`}
            actions={<div className="no-print flex flex-wrap items-center gap-2 text-xs">
              <label className="flex items-center gap-1">من <input type="date" className="input h-8 min-h-0 w-36 py-1" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
              <label className="flex items-center gap-1">إلى <input type="date" className="input h-8 min-h-0 w-36 py-1" value={to} onChange={(e) => setTo(e.target.value)} /></label>
            </div>} bodyClass="">
            {st.error && <div className="p-4"><ErrorBox message={st.error} /></div>}
            {st.loading && !st.data ? <div className="p-4"><Loading /></div> : st.data && (
              st.data.lines.length === 0 && Number(st.data.opening) === 0 ? <EmptyState title="لا توجد حركات" icon="book" /> : (
                <TableWrap className="rounded-none border-0">
                  <table className="tbl">
                    <thead><tr><th>التاريخ</th><th>رقم القيد</th><th>البيان</th><th>النوع</th><th className="n">مدين</th><th className="n">دائن</th><th className="n">الرصيد</th></tr></thead>
                    <tbody>
                      {from && (
                        <tr><td colSpan={6} className="text-muted">رصيد افتتاحي</td><td className="n"><Money v={st.data.opening} signed /></td></tr>
                      )}
                      {st.data.lines.map((l: any, i: number) => {
                        const href = srcLink(l.source_type, l.source_id);
                        return (
                          <tr key={i}>
                            <td className="whitespace-nowrap"><Num>{fmtDate(l.entry_date)}</Num></td>
                            <td className="text-muted"><Num>{l.entry_number}</Num></td>
                            <td className="min-w-[14rem]">{href ? <Link className="hover:text-brand-fg hover:underline" href={href}>{l.description}</Link> : l.description}</td>
                            <td><Badge>{SOURCE_TYPE[l.source_type] ?? l.source_type}</Badge></td>
                            <td className="n">{Number(l.debit) ? <Money v={l.debit} /> : ''}</td>
                            <td className="n">{Number(l.credit) ? <Money v={l.credit} /> : ''}</td>
                            <td className="n font-medium"><Money v={l.running_balance} signed /></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </TableWrap>
              )
            )}
          </Card>
        </div>
      )}
    </>
  );
}
