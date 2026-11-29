'use client';
import { useState } from 'react';
import { Badge, Card, EmptyState, ErrorBox, Loading, PageHeader, Qty, TableWrap } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';

export default function ExpiringPage() {
  const [days, setDays] = useState('30');
  const { data, error, loading, reload } = useApi<any[]>(`/stock/expiring?days=${days}`);
  return (
    <>
      <PageHeader title="أصناف قريبة الانتهاء" subtitle="الدفعات المنتهية أو التي تنتهي خلال الفترة المحددة"
        actions={<select className="input w-40" value={days} onChange={(e) => setDays(e.target.value)} aria-label="الفترة">
          {['7', '14', '30', '60', '90', '180'].map((d) => <option key={d} value={d}>خلال {d} يوم</option>)}
        </select>} />
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? <Card><EmptyState title="لا توجد أصناف قريبة الانتهاء" icon="check" /></Card> : (
        <TableWrap tall>
          <table className="tbl">
            <thead><tr><th>المستودع</th><th>الرمز</th><th>الصنف</th><th>الدفعة</th><th>تاريخ الانتهاء</th><th className="n">الأيام المتبقية</th><th className="n">الكمية</th></tr></thead>
            <tbody>
              {data.map((r, i) => {
                const d = Number(r.days_left);
                return (
                  <tr key={i}>
                    <td className="text-muted">{r.warehouse_name}</td>
                    <td><span className="num text-muted">{r.sku}</span></td>
                    <td className="font-medium">{r.product_name}</td>
                    <td><span className="num">{r.batch_no}</span></td>
                    <td><span className="num">{fmtDate(r.expiry_date)}</span></td>
                    <td className="n">{d < 0 ? <Badge tone="bad">منتهي منذ <span className="num">{-d}</span> يوم</Badge> : <Badge tone={d <= 7 ? 'bad' : 'warn'}><span className="num">{d}</span> يوم</Badge>}</td>
                    <td className="n"><Qty v={r.qty} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      ))}
    </>
  );
}
