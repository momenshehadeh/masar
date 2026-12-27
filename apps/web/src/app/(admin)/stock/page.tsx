'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Fragment, Suspense, useMemo, useState } from 'react';
import { matches, ResultCount, useColFilters } from '@/components/col-filter';
import { StockActions } from '@/components/stock-actions';
import { Badge, Card, EmptyState, ErrorBox, Loading, Money, PageHeader, Qty, SearchInput, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useWarehouses } from '@/lib/data';
import { fmtDate, fmtQty, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { WAREHOUSE_TYPE } from '@/lib/labels';
import { milliToStr, toMilli } from '@/lib/money';
import { cartonText } from '@/lib/pack';
import { can } from '@/lib/roles';

function expiryTone(d: string | null): 'bad' | 'warn' | 'neutral' {
  if (!d) return 'neutral';
  const days = (new Date(d).getTime() - new Date(todayISO()).getTime()) / 86400000;
  return days < 0 ? 'bad' : days <= 30 ? 'warn' : 'neutral';
}
const cartons = (r: any, qty = r.qty) => cartonText(qty, r.carton_factor, r.carton_unit, r.base_unit);

function Stock() {
  const { user } = useAuth();
  const params = useSearchParams();
  const whs = useWarehouses();
  const [wh, setWh] = useState(params.get('wh') ?? '');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const { data, error, loading, reload } = useApi<any[]>(`/stock/balances${qs({ warehouseId: wh })}`);
  const showBarcode = can(user?.role, 'barcodeView');
  const showMoves = can(user?.role, 'stockDocs');
  const found = useMemo(() => (search.trim() ? (data ?? []).filter((r) => matches(`${r.product_name} ${r.sku} ${r.sap_code ?? ''} ${r.barcode ?? ''}`, search)) : data ?? []), [data, search]);
  const flt = useColFilters(found, {
    wh: (r) => r.warehouse_name, sku: (r) => r.sku, name: (r) => r.product_name, qty: (r) => fmtQty(r.qty), carton: (r) => cartons(r), cost: (r) => r.avg_cost, value: (r) => r.value,
    expiry: (r) => (r.nearest_expiry ? fmtDate(r.nearest_expiry) : ''), barcode: (r) => r.barcode,
  });
  const totalValue = milliToStr(flt.rows.reduce((a, r) => a + toMilli(r.value), 0n));

  return (
    <>
      <PageHeader title="أرصدة المخزون" subtitle="اضغط على الصنف لتشوف دفعاته، أو «الحركات» لتشوف متى دخل ومتى طلع" actions={<StockActions />} />
      <Card className="mb-4" bodyClass="grid gap-3 p-3 sm:grid-cols-[16rem_1fr]">
        <select className="input" value={wh} onChange={(e) => setWh(e.target.value)} aria-label="المستودع">
          <option value="">كل المستودعات</option>
          {whs.data?.map((w) => <option key={w.id} value={w.id}>{w.name} ({WAREHOUSE_TYPE[w.type]})</option>)}
        </select>
        <SearchInput value={search} onChange={setSearch} placeholder="الاسم أو الرمز أو الباركود" />
      </Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? <Card><EmptyState title="لا يوجد رصيد" hint="لا توجد كميات في هذا المستودع" icon="box" /></Card> : (
        <>
          <ResultCount shown={flt.rows.length} total={data.length} active={flt.active || !!search} clear={() => { flt.clear(); setSearch(''); }} />
          <TableWrap tall>
            <table className="tbl">
              <thead><tr>
                {flt.th('wh', 'المستودع', { select: true })}{flt.th('sku', 'الرمز')}{flt.th('name', 'الصنف')}{flt.th('qty', 'الكمية', { n: true })}{flt.th('carton', 'كرتون')}
                {flt.th('cost', 'متوسط التكلفة', { n: true })}{flt.th('value', 'القيمة', { n: true })}{flt.th('expiry', 'أقرب انتهاء')}{showMoves && <th>الحركات</th>}{showBarcode && flt.th('barcode', 'الباركود')}
              </tr></thead>
              <tbody>
                {flt.rows.map((r) => {
                  const k = `${r.warehouse_id}|${r.product_id}`;
                  return (
                    <Fragment key={k}>
                      <tr className={r.batches?.length ? 'clickable' : ''} onClick={() => r.batches?.length && setOpen(open === k ? null : k)}>
                        <td className="text-muted">{r.warehouse_name}</td>
                        <td className="text-muted"><span className="num">{r.sku}</span></td>
                        <td className="min-w-[10rem] font-medium">{r.product_name}{r.batches?.length ? <div className="text-xs font-normal text-brand-fg">{r.batches.length} دفعة {open === k ? '▲' : '▼'}</div> : null}</td>
                        <td className="n"><Qty v={r.qty} unit={r.base_unit} /></td>
                        <td className="whitespace-nowrap font-medium">{cartons(r) || <span className="text-faint">—</span>}</td>
                        <td className="n text-muted"><Money v={r.avg_cost ?? 0} /></td>
                        <td className="n"><Money v={r.value} /></td>
                        <td>{r.nearest_expiry ? <Badge tone={expiryTone(r.nearest_expiry)}><span className="num">{fmtDate(r.nearest_expiry)}</span></Badge> : <span className="text-faint">—</span>}</td>
                        {showMoves && <td><Link href={`/stock/movements?product=${r.product_id}&wh=${r.warehouse_id}`} onClick={(e) => e.stopPropagation()} className="text-xs font-medium text-brand-fg hover:underline">الحركات</Link></td>}
                        {showBarcode && <td>{r.barcode ? <span className="num">{r.barcode}</span> : <span className="text-faint">—</span>}</td>}
                      </tr>
                      {open === k && r.batches.map((b: any) => (
                        <tr key={b.batchId} className="bg-surface-2">
                          <td></td><td colSpan={2} className="text-xs text-muted">دفعة <span className="num font-medium text-fg">{b.batchNo}</span></td>
                          <td className="n text-xs"><span className="num">{fmtQty(b.qty)}</span></td><td className="text-xs">{cartons(r, b.qty)}</td><td></td><td></td>
                          <td className="text-xs">{b.expiryDate ? <Badge tone={expiryTone(b.expiryDate)}><span className="num">{fmtDate(b.expiryDate)}</span></Badge> : '—'}</td>
                          {showMoves && <td></td>}{showBarcode && <td></td>}
                        </tr>
                      ))}
                    </Fragment>
                  );
                })}
              </tbody>
              <tfoot><tr><td colSpan={6}>إجمالي القيمة ({flt.rows.length} سطر)</td><td className="n"><Money v={totalValue} /></td><td colSpan={1 + Number(showMoves) + Number(showBarcode)}></td></tr></tfoot>
            </table>
          </TableWrap>
        </>
      ))}
    </>
  );
}

export default function StockPage() {
  return <Suspense><Stock /></Suspense>;
}
