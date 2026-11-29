'use client';
import { useState } from 'react';
import { DateRange } from '@/components/date-range';
import { Card, EmptyState, ErrorBox, Loading, Money, PageHeader, Qty, TableWrap, useSort } from '@/components/ui';
import { qs } from '@/lib/api';
import { fmtPct, monthStartISO, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { milliToStr, toMilli } from '@/lib/money';

const NUMERIC = ['qty_sold', 'sales_net', 'sales_cost', 'returned_net', 'damaged_net', 'damage_loss', 'net_revenue', 'profit', 'margin_pct', 'return_rate_pct', 'customers'];

export default function ProductProfitPage() {
  const [range, setRange] = useState({ from: monthStartISO(), to: todayISO() });
  const { data, error, loading, reload } = useApi<any[]>(`/reports/products${qs(range)}`);
  const { sorted, th } = useSort(data, { key: 'profit', dir: 'desc' }, NUMERIC);
  const total = (k: string) => milliToStr((data ?? []).reduce((a, r) => a + toMilli(r[k]), 0n));

  return (
    <>
      <PageHeader title="ربحية الأصناف" subtitle="صافي الربح = صافي المبيعات − المرتجعات والتوالف − التكلفة + تكلفة المرتجعات الصالحة. اضغط على عنوان العمود للترتيب." />
      <Card className="mb-4" bodyClass="p-3"><DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} /></Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? <Card><EmptyState title="لا توجد حركة في هذه الفترة" icon="chart" /></Card> : (
        <TableWrap tall>
          <table className="tbl">
            <thead>
              <tr>
                {th('name', 'الصنف')}
                {th('qty_sold', 'الكمية المباعة', 'n')}
                {th('sales_net', 'صافي المبيعات', 'n')}
                {th('returned_net', 'المرتجعات', 'n')}
                {th('damaged_net', 'التوالف', 'n')}
                {th('sales_cost', 'التكلفة', 'n')}
                {th('profit', 'صافي الربح', 'n')}
                {th('margin_pct', 'الهامش', 'n')}
                {th('return_rate_pct', 'نسبة الإرجاع', 'n')}
                {th('customers', 'العملاء', 'n')}
              </tr>
            </thead>
            <tbody>
              {sorted.map((p: any) => (
                <tr key={p.id}>
                  <td><div className="font-medium">{p.name}</div><div className="text-xs text-muted"><span className="num">{p.sku}</span>{p.category && ` · ${p.category}`}</div></td>
                  <td className="n"><Qty v={p.qty_sold} unit={p.base_unit} /></td>
                  <td className="n"><Money v={p.sales_net} /></td>
                  <td className="n text-muted"><Money v={p.returned_net} /></td>
                  <td className="n text-muted"><Money v={p.damaged_net} /></td>
                  <td className="n text-muted"><Money v={p.sales_cost} /></td>
                  <td className="n font-semibold"><Money v={p.profit} signed /></td>
                  <td className="n"><span className={`num ${Number(p.margin_pct) < 0 ? 'text-bad' : Number(p.margin_pct) < 10 ? 'text-warn' : ''}`}>{fmtPct(p.margin_pct)}</span></td>
                  <td className="n"><span className={`num ${Number(p.return_rate_pct) > 5 ? 'font-semibold text-bad' : ''}`}>{fmtPct(p.return_rate_pct)}</span></td>
                  <td className="n"><span className="num">{p.customers}</span></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>الإجمالي</td><td></td><td className="n"><Money v={total('sales_net')} /></td><td className="n"><Money v={total('returned_net')} /></td>
                <td className="n"><Money v={total('damaged_net')} /></td><td className="n"><Money v={total('sales_cost')} /></td><td className="n"><Money v={total('profit')} signed /></td><td colSpan={3}></td>
              </tr>
            </tfoot>
          </table>
        </TableWrap>
      ))}
    </>
  );
}
