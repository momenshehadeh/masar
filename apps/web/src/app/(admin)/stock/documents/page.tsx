'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { StockActions } from '@/components/stock-actions';
import { Badge, Card, EmptyState, ErrorBox, Loading, Money, PageHeader, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { useWarehouses } from '@/lib/data';
import { fmtDateTime } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { STOCK_DOC_TYPE } from '@/lib/labels';

export default function StockDocumentsPage() {
  const router = useRouter();
  const [type, setType] = useState('');
  const [warehouseId, setWh] = useState('');
  const whs = useWarehouses();
  const { data, error, loading, reload } = useApi<any[]>(`/stock/documents${qs({ type, warehouseId })}`);
  return (
    <>
      <PageHeader title="مستندات المخزون" subtitle="آخر 100 مستند" actions={<StockActions />} />
      <Card className="mb-4" bodyClass="grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-[14rem_16rem]">
        <select className="input" value={type} onChange={(e) => setType(e.target.value)} aria-label="النوع">
          <option value="">كل الأنواع</option>
          {Object.entries(STOCK_DOC_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="input" value={warehouseId} onChange={(e) => setWh(e.target.value)} aria-label="المستودع">
          <option value="">كل المستودعات</option>
          {whs.data?.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? <Card><EmptyState title="لا توجد مستندات" icon="list" /></Card> : (
        <TableWrap tall>
          <table className="tbl">
            <thead><tr><th>الرقم</th><th>النوع</th><th>التاريخ</th><th>من</th><th>إلى</th><th>المورد / ملاحظات</th><th className="n">التكلفة</th><th>بواسطة</th></tr></thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.id} className="clickable" onClick={() => router.push(`/stock/documents/${d.id}`)}>
                  <td><span className="num font-medium">{d.number}</span></td>
                  <td><Badge tone={d.type === 'damage_writeoff' ? 'bad' : d.type === 'receipt' ? 'ok' : d.type === 'adjustment' ? 'warn' : 'brand'}>{STOCK_DOC_TYPE[d.type]}</Badge></td>
                  <td><span className="num">{fmtDateTime(d.doc_date)}</span></td>
                  <td className="text-muted">{d.type === 'receipt' ? '—' : d.from_warehouse}</td>
                  <td className="text-muted">{d.to_warehouse}</td>
                  <td className="max-w-[16rem] truncate">{d.supplier_name ?? d.notes ?? ''}</td>
                  <td className="n">{Number(d.total_cost) ? <Money v={d.total_cost} signed /> : <span className="text-faint">—</span>}</td>
                  <td className="text-xs text-muted">{d.created_by_name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      ))}
    </>
  );
}
