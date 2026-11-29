'use client';
import { useState } from 'react';
import { HBarChart, VBarChart } from '@/components/charts';
import { DateRange } from '@/components/date-range';
import { Card, EmptyState, ErrorBox, Loading, Money, PageHeader, TableWrap, Tabs } from '@/components/ui';
import { qs } from '@/lib/api';
import { fmtDayShort, fmtInt, monthStartISO, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { milliToStr, toMilli } from '@/lib/money';

type G = 'rep' | 'region' | 'customer' | 'day' | 'month';
const LABEL: Record<G, string> = { rep: 'المندوب', region: 'المنطقة', customer: 'العميل', day: 'اليوم', month: 'الشهر' };

export default function SalesReportPage() {
  const [g, setG] = useState<G>('rep');
  const [range, setRange] = useState({ from: monthStartISO(), to: todayISO() });
  const { data, error, loading, reload } = useApi<any[]>(`/reports/sales${qs({ groupBy: g, ...range })}`);
  const total = (k: string) => milliToStr((data ?? []).reduce((a, r) => a + toMilli(r[k]), 0n));
  const timeSeries = g === 'day' || g === 'month';
  const chartRows = timeSeries ? data ?? [] : (data ?? []).slice(0, 15);
  const series = [{ key: 'net', label: 'صافي المبيعات' }, { key: 'profit', label: 'صافي الربح' }];

  return (
    <>
      <PageHeader title="تحليل المبيعات" subtitle="المبيعات قبل الضريبة والربح بعد خصم المرتجعات، بالدينار" />
      <Tabs value={g} onChange={setG} tabs={(Object.keys(LABEL) as G[]).map((k) => ({ key: k, label: `حسب ${LABEL[k]}` }))} />
      <Card className="mb-4" bodyClass="p-3"><DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} /></Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? <Card><EmptyState title="لا توجد مبيعات في هذه الفترة" icon="chart" /></Card> : (
        <div className="space-y-5">
          <Card title={`صافي المبيعات والربح حسب ${LABEL[g]}`} subtitle={!timeSeries && data.length > 15 ? 'أعلى 15' : undefined}>
            {timeSeries
              ? <VBarChart data={chartRows} x="label" series={series} xFmt={g === 'day' ? fmtDayShort : undefined} />
              : <HBarChart data={chartRows} labelKey="label" series={series} />}
          </Card>
          <TableWrap tall>
            <table className="tbl">
              <thead><tr><th>{LABEL[g]}</th><th className="n">الفواتير</th><th className="n">العملاء</th><th className="n">الصافي</th><th className="n">الضريبة</th><th className="n">المجموع</th><th className="n">المرتجعات</th><th className="n">صافي الربح</th></tr></thead>
              <tbody>
                {data.map((r) => (
                  <tr key={r.key}>
                    <td className="font-medium">{timeSeries ? <span className="num">{r.label}</span> : r.label}</td>
                    <td className="n"><span className="num">{fmtInt(r.invoices)}</span></td>
                    <td className="n"><span className="num">{fmtInt(r.customers)}</span></td>
                    <td className="n"><Money v={r.net} /></td>
                    <td className="n text-muted"><Money v={r.tax} /></td>
                    <td className="n"><Money v={r.total} /></td>
                    <td className="n text-muted"><Money v={r.returns_net} /></td>
                    <td className="n font-semibold"><Money v={r.profit} signed /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td>الإجمالي</td><td className="n"><span className="num">{fmtInt(data.reduce((a, r) => a + Number(r.invoices), 0))}</span></td><td></td>
                  <td className="n"><Money v={total('net')} /></td><td className="n"><Money v={total('tax')} /></td><td className="n"><Money v={total('total')} /></td>
                  <td className="n"><Money v={total('returns_net')} /></td><td className="n"><Money v={total('profit')} signed /></td></tr>
              </tfoot>
            </table>
          </TableWrap>
        </div>
      ))}
    </>
  );
}
