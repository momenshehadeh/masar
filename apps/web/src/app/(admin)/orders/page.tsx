'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Card, EmptyState, ErrorBox, Loading, Money, PageHeader, TableWrap, Tabs } from '@/components/ui';
import { qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useReps } from '@/lib/data';
import { fmtDate, fmtDateTime, fmtQty } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { ORDER_STATUS } from '@/lib/labels';
import { can } from '@/lib/roles';


function Loading_() {
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const [date, setDate] = useState(tomorrow);
  const { data, error, loading, reload } = useApi<any[]>(`/orders/loading${qs({ date })}`);
  const reps = [...new Map((data ?? []).map((r) => [r.rep_id, r])).values()];
  return (
    <>
      <Card className="mb-4" bodyClass="flex flex-wrap items-center gap-3 p-3 text-sm">
        <label className="flex items-center gap-2">الطلبيات المفتوحة للتسليم حتى <input type="date" className="input h-9 min-h-0 w-40 py-1" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <span className="text-xs text-muted">«الناقص» = المطلوب ناقص الموجود بالسيارة، هاد اللي لازم يتحمّل.</span>
      </Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (reps.length === 0 ? <Card><EmptyState title="ما في طلبيات مفتوحة لهالتاريخ" icon="truck" /></Card> : (
        <div className="space-y-5">
          {reps.map((r) => {
            const rows = data.filter((x) => x.rep_id === r.rep_id);
            return (
              <Card key={r.rep_id} title={r.rep_name} subtitle={r.van_name ?? 'بدون سيارة'} bodyClass="">
                <TableWrap className="rounded-none border-0">
                  <table className="tbl">
                    <thead><tr><th>الصنف</th><th className="n">الطلبيات</th><th className="n">المطلوب</th><th className="n">بالسيارة</th><th className="n">الناقص للتحميل</th></tr></thead>
                    <tbody>
                      {rows.map((x) => {
                        const short = Number(x.ordered) - Number(x.in_van);
                        return (
                          <tr key={x.product_id}>
                            <td><div className="font-medium">{x.product_name}</div><div className="text-xs text-muted num">{x.sku}</div></td>
                            <td className="n"><span className="num">{x.orders}</span></td>
                            <td className="n"><span className="num">{fmtQty(x.ordered)}</span> <span className="text-xs text-muted">{x.base_unit}</span></td>
                            <td className="n"><span className="num">{fmtQty(x.in_van)}</span></td>
                            <td className="n">{short > 0 ? <span className="num font-semibold text-warn">{fmtQty(String(short))}</span> : <Badge tone="ok">متوفر</Badge>}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </TableWrap>
              </Card>
            );
          })}
        </div>
      ))}
    </>
  );
}

export default function OrdersPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<'pending_approval' | 'open' | 'all' | 'loading'>('open');
  const [kind, setKind] = useState('');
  const [repId, setRep] = useState('');
  const reps = useReps();
  const { data, error, loading, reload } = useApi<any[]>(tab === 'loading' ? null : `/orders${qs({ status: tab, repId: repId || undefined, fulfillFrom: kind || undefined })}`);

  return (
    <>
      <PageHeader title="الطلبيات" subtitle="طلبيات الكاش فان المسبقة (تحميل السيارات)، وطلبيات مندوبي الذمم الآجلة اللي بتتجهّز من المستودع" />
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'pending_approval', label: 'بانتظار الموافقة' }, { key: 'open', label: 'المفتوحة' }, { key: 'all', label: 'الكل' }, ...(can(user?.role, 'ordersLoading') ? [{ key: 'loading' as const, label: 'تجهيز التحميل' }] : [])]} />
      {tab === 'loading' ? <Loading_ /> : (
        <>
          <Card className="mb-4" bodyClass="flex flex-wrap gap-3 p-3">
            <select className="input max-w-xs" value={repId} onChange={(e) => setRep(e.target.value)}>
              <option value="">كل المندوبين</option>{reps.data?.map((r) => <option key={r.id} value={r.id}>{r.full_name}</option>)}
            </select>
            <select className="input max-w-xs" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">كل الطلبيات</option><option value="warehouse">مندوبي الذمم (من المستودع)</option><option value="van">الكاش فان (من السيارة)</option>
            </select>
          </Card>
          {error && <ErrorBox message={error} retry={reload} />}
          {loading && !data ? <Loading /> : data && (data.length === 0 ? <Card><EmptyState title="لا توجد طلبيات" hint="المندوب بيسجّل الطلبية من صفحة العميل بالتطبيق" icon="list" /></Card> : (
            <TableWrap>
              <table className="tbl">
                <thead><tr><th>الرقم</th><th>العميل</th><th>المندوب</th><th>النوع</th><th>التسليم</th><th>الحالة</th><th className="n">الأصناف</th><th className="n">القيمة التقديرية</th></tr></thead>
                <tbody>
                  {data.map((o) => (
                    <tr key={o.id}>
                      <td><Link href={`/orders/${o.id}`} className="num font-medium hover:text-brand-fg hover:underline">{o.number}</Link><div className="text-xs text-muted num">{fmtDateTime(o.created_at)}</div></td>
                      <td>{o.customer_name}</td>
                      <td>{o.rep_name}</td>
                      <td className="text-xs">{o.fulfill_from === 'warehouse' ? <Badge tone="accent">ذمم · مستودع</Badge> : <Badge>كاش فان</Badge>}</td>
                      <td><span className="num">{fmtDate(o.delivery_date)}</span></td>
                      <td><Badge tone={ORDER_STATUS[o.status].tone}>{ORDER_STATUS[o.status].label}</Badge>{o.invoice_number && <div className="text-xs text-muted num">{o.invoice_number}</div>}</td>
                      <td className="n"><span className="num">{o.lines}</span></td>
                      <td className="n"><Money v={o.est_total} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          ))}
        </>
      )}
    </>
  );
}
