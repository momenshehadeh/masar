'use client';
import { useState } from 'react';
import { Badge, Button, Card, ErrorBox, Field, Loading, Money, PageHeader } from '@/components/ui';
import { qs } from '@/lib/api';
import { todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';

function Section({ title, rows, total, extra }: { title: string; rows: any[]; total: string; extra?: React.ReactNode }) {
  return (
    <Card title={title} bodyClass="divide-y divide-line">
      {rows.map((r) => (
        <div key={r.code} className="flex justify-between px-4 py-2 text-sm"><span><span className="num me-2 text-muted">{r.code}</span>{r.name}</span><Money v={r.amount} signed /></div>
      ))}
      {extra}
      <div className="flex justify-between bg-surface-2 px-4 py-2.5 font-bold"><span>إجمالي {title}</span><Money v={total} cur /></div>
    </Card>
  );
}

export default function BalanceSheetPage() {
  const [to, setTo] = useState(todayISO());
  const { data: d, error, loading, reload } = useApi<any>(`/accounting/balance-sheet${qs({ to })}`);
  return (
    <>
      <PageHeader title="الميزانية العمومية" subtitle="المركز المالي كما في التاريخ المحدد"
        actions={<>{d && (d.balanced ? <Badge tone="ok" dot>متوازنة</Badge> : <Badge tone="bad" dot>غير متوازنة</Badge>)}<Button variant="secondary" size="sm" icon="print" onClick={() => window.print()}>طباعة</Button></>} />
      <Card className="no-print mb-4" bodyClass="p-3"><Field label="كما في" className="w-48"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field></Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !d ? <Loading /> : d && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Section title="الأصول" rows={d.assets} total={d.totals.assets} />
          <div className="space-y-5">
            <Section title="الخصوم" rows={d.liabilities} total={d.totals.liabilities} />
            <Section title="حقوق الملكية" rows={d.equity} total={d.totals.equity}
              extra={<div className="flex justify-between px-4 py-2 text-sm"><span>أرباح الفترة الحالية (غير مقفلة)</span><Money v={d.currentProfit} signed /></div>} />
            <div className="card flex justify-between p-4 font-bold"><span>الخصوم وحقوق الملكية</span><Money v={d.totals.liabilitiesAndEquity} cur /></div>
          </div>
        </div>
      )}
    </>
  );
}
