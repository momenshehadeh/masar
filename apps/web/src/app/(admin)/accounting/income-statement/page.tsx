'use client';
import { useState } from 'react';
import { DateRange } from '@/components/date-range';
import { Button, Card, ErrorBox, Loading, Money, PageHeader } from '@/components/ui';
import { qs } from '@/lib/api';
import { fmtPct, monthStartISO, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';

function Row({ label, v, strong, indent, neg, sub }: { label: string; v: string; strong?: boolean; indent?: boolean; neg?: boolean; sub?: React.ReactNode }) {
  return (
    <div className={`flex items-center justify-between gap-4 px-4 py-2.5 ${strong ? 'bg-surface-2 font-bold' : ''} ${indent ? 'ps-8 text-sm' : ''}`}>
      <span>{label}{sub && <span className="ms-2 text-xs font-normal text-muted">{sub}</span>}</span>
      <span className={strong ? 'text-base' : ''}>{neg && Number(v) !== 0 ? <span className="text-muted">(</span> : null}<Money v={v} signed={strong} />{neg && Number(v) !== 0 ? <span className="text-muted">)</span> : null}</span>
    </div>
  );
}

export default function IncomeStatementPage() {
  const [range, setRange] = useState({ from: monthStartISO(), to: todayISO() });
  const { data: d, error, loading, reload } = useApi<any>(`/accounting/income-statement${qs(range)}`);
  return (
    <>
      <PageHeader title="قائمة الدخل" subtitle="بالدينار الأردني" actions={<Button variant="secondary" size="sm" icon="print" onClick={() => window.print()}>طباعة</Button>} />
      <Card className="no-print mb-4" bodyClass="p-3"><DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} /></Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !d ? <Loading /> : d && (
        <div className="grid gap-5 lg:grid-cols-[1fr_18rem]">
          <Card bodyClass="divide-y divide-line">
            <Row label="المبيعات" v={d.sales} />
            <Row label="ناقص: المردودات والمسموحات" v={d.returns} neg indent />
            <Row label="صافي المبيعات" v={d.netSales} strong />
            <Row label="ناقص: تكلفة البضاعة المباعة" v={d.cogs} neg indent />
            <Row label="مجمل الربح" v={d.grossProfit} strong sub={<>هامش <span className="num">{fmtPct(d.grossMarginPct)}</span></>} />
            {Number(d.otherRevenue) !== 0 && <Row label="إيرادات أخرى" v={d.otherRevenue} indent />}
            {d.expenses.map((e: any) => <Row key={e.code} label={`${e.code} ${e.name}`} v={e.amount} neg indent />)}
            <Row label="إجمالي المصاريف" v={d.totalExpenses} neg />
            <Row label="صافي الربح" v={d.netProfit} strong />
          </Card>
          <div className="space-y-3">
            <div className="card p-4"><div className="text-xs text-muted">صافي المبيعات</div><div className="mt-1 text-xl font-bold"><Money v={d.netSales} cur /></div></div>
            <div className="card p-4"><div className="text-xs text-muted">هامش مجمل الربح</div><div className="mt-1 text-xl font-bold num">{fmtPct(d.grossMarginPct)}</div></div>
            <div className="card p-4"><div className="text-xs text-muted">صافي الربح</div><div className="mt-1 text-xl font-bold"><Money v={d.netProfit} cur signed /></div></div>
          </div>
        </div>
      )}
    </>
  );
}
