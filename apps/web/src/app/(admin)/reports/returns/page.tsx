'use client';
import { useState } from 'react';
import { HBarChart } from '@/components/charts';
import { DateRange } from '@/components/date-range';
import { Badge, Card, EmptyState, ErrorBox, Loading, Money, PageHeader, Qty, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { fmtInt, fmtPct, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { REASON_LABEL, RETURN_KIND } from '@/lib/labels';

export default function ReturnsAnalysisPage() {
  const [range, setRange] = useState({ from: todayISO(-89), to: todayISO() });
  const { data, error, loading, reload } = useApi<any>(`/reports/returns-analysis${qs(range)}`);
  return (
    <>
      <PageHeader title="تحليل المرتجعات والتوالف" subtitle="المعتمدة فقط، حسب السبب والمندوب" />
      <Card className="mb-4" bodyClass="p-3"><DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} /></Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.byReason.length === 0 ? <Card><EmptyState title="لا توجد مرتجعات معتمدة في هذه الفترة" icon="return" /></Card> : (
        <div className="grid gap-5 xl:grid-cols-2">
          <Card title="حسب السبب" subtitle="صافي القيمة قبل الضريبة">
            <HBarChart data={data.byReason.map((r: any) => ({ ...r, label: `${REASON_LABEL[r.reason_code] ?? r.reason_code} (${RETURN_KIND[r.kind]})` }))} labelKey="label" series={[{ key: 'net', label: 'القيمة' }]} />
          </Card>
          <Card title="حسب المندوب" bodyClass="p-0">
            <table className="tbl">
              <thead><tr><th>المندوب</th><th className="n">المرتجعات</th><th className="n">التوالف</th><th className="n">مبيعاته</th><th className="n">النسبة من المبيعات</th></tr></thead>
              <tbody>
                {data.byRep.map((r: any) => (
                  <tr key={r.full_name}>
                    <td className="font-medium">{r.full_name}</td>
                    <td className="n"><Money v={r.returns ?? 0} /></td>
                    <td className="n"><Money v={r.damages ?? 0} /></td>
                    <td className="n text-muted"><Money v={r.sales ?? 0} /></td>
                    <td className="n">{r.pct_of_sales == null ? '—' : <span className={`num ${Number(r.pct_of_sales) > 5 ? 'font-semibold text-bad' : ''}`}>{fmtPct(r.pct_of_sales)}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <div className="xl:col-span-2">
            <TableWrap>
              <table className="tbl">
                <thead><tr><th>النوع</th><th>السبب</th><th className="n">المستندات</th><th className="n">الكمية</th><th className="n">القيمة</th><th className="n">التكلفة</th></tr></thead>
                <tbody>
                  {data.byReason.map((r: any) => (
                    <tr key={r.kind + r.reason_code}>
                      <td><Badge tone={r.kind === 'damage' ? 'bad' : 'info'}>{RETURN_KIND[r.kind]}</Badge></td>
                      <td className="font-medium">{REASON_LABEL[r.reason_code] ?? r.reason_code}</td>
                      <td className="n"><span className="num">{fmtInt(r.documents)}</span></td>
                      <td className="n"><Qty v={r.qty} /></td>
                      <td className="n"><Money v={r.net} /></td>
                      <td className="n text-muted"><Money v={r.cost} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </div>
        </div>
      ))}
    </>
  );
}
