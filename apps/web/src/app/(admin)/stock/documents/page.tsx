'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { StockActions } from '@/components/stock-actions';
import { ResultCount, useColFilters } from '@/components/col-filter';
import { Badge, Card, EmptyState, ErrorBox, Loading, Money, PageHeader, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { useWarehouses } from '@/lib/data';
import { fmtDateTime } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { STOCK_DOC_TYPE } from '@/lib/labels';

function Documents() {
  const router = useRouter();
  const [warehouseId, setWh] = useState(useSearchParams().get('wh') ?? '');
  const whs = useWarehouses();
  const { data, error, loading, reload } = useApi<any[]>(`/stock/documents${qs({ warehouseId })}`);
  const flt = useColFilters(data, {
    number: (d) => d.number, type: (d) => STOCK_DOC_TYPE[d.type], date: (d) => fmtDateTime(d.doc_date), from: (d) => (d.type === 'receipt' ? '' : d.from_warehouse), to: (d) => d.to_warehouse,
    supplier: (d) => d.supplier_name, notes: (d) => d.notes, cost: (d) => d.total_cost, by: (d) => d.created_by_name,
  });
  return (
    <>
      <PageHeader title="مستندات المخزون" subtitle="كل استلام وسحب وتحميل وإتلاف. ظاهر آخر 500 مستند" actions={<StockActions />} />
      <Card className="mb-4" bodyClass="p-3 sm:max-w-xs">
        <select className="input" value={warehouseId} onChange={(e) => setWh(e.target.value)} aria-label="المستودع">
          <option value="">كل المستودعات</option>
          {whs.data?.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? <Card><EmptyState title="لا توجد مستندات" icon="list" /></Card> : (<>
        <ResultCount shown={flt.rows.length} total={data.length} active={flt.active} clear={flt.clear} />
        <TableWrap tall>
          <table className="tbl">
            <thead><tr>{flt.th('number', 'الرقم')}{flt.th('type', 'النوع', { select: true })}{flt.th('date', 'التاريخ')}{flt.th('from', 'من', { select: true })}{flt.th('to', 'إلى', { select: true })}{flt.th('supplier', 'المورد', { select: true })}{flt.th('notes', 'ملاحظات')}{flt.th('cost', 'التكلفة', { n: true })}{flt.th('by', 'بواسطة', { select: true })}</tr></thead>
            <tbody>
              {flt.rows.map((d) => (
                <tr key={d.id} className="clickable" onClick={() => router.push(`/stock/documents/${d.id}`)}>
                  <td><span className="num font-medium">{d.number}</span></td>
                  <td><Badge tone={d.type === 'damage_writeoff' ? 'bad' : d.type === 'receipt' ? 'ok' : d.type === 'adjustment' ? 'warn' : 'brand'}>{STOCK_DOC_TYPE[d.type]}</Badge></td>
                  <td><span className="num">{fmtDateTime(d.doc_date)}</span></td>
                  <td className="text-muted">{d.type === 'receipt' ? '—' : d.from_warehouse}</td>
                  <td className="text-muted">{d.to_warehouse}</td>
                  <td className="font-medium">{d.supplier_name ?? <span className="text-faint">—</span>}</td>
                  <td className="max-w-[14rem] truncate text-muted">{d.notes ?? ''}</td>
                  <td className="n">{Number(d.total_cost) ? <Money v={d.total_cost} signed /> : <span className="text-faint">—</span>}</td>
                  <td className="text-xs text-muted">{d.created_by_name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      </>))}
    </>
  );
}

export default function StockDocumentsPage() {
  return <Suspense><Documents /></Suspense>;
}
