'use client';
import { Fragment, useState } from 'react';
import { Badge, Card, EmptyState, ErrorBox, Loading, Money, PageHeader, Qty, SearchInput, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { useWarehouses } from '@/lib/data';
import { fmtDate, fmtQty, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { WAREHOUSE_TYPE } from '@/lib/labels';
import { milliToStr, toMilli } from '@/lib/money';
import { StockActions } from '@/components/stock-actions';

function expiryTone(d: string | null): 'bad' | 'warn' | 'neutral' {
  if (!d) return 'neutral';
  const days = (new Date(d).getTime() - new Date(todayISO()).getTime()) / 86400000;
  return days < 0 ? 'bad' : days <= 30 ? 'warn' : 'neutral';
}

export default function StockPage() {
  const whs = useWarehouses();
  const [wh, setWh] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const { data, error, loading, reload } = useApi<any[]>(`/stock/balances${qs({ warehouseId: wh })}`);
  const rows = (data ?? []).filter((r) => !search || r.product_name.includes(search) || r.sku.toLowerCase().includes(search.toLowerCase()));
  const totalValue = milliToStr(rows.reduce((a, r) => a + toMilli(r.value), 0n));

  return (
    <>
      <PageHeader title="أرصدة المخزون" subtitle="الكميات بالوحدة الأساسية، والقيمة بمتوسط التكلفة المرجّح" actions={<StockActions />} />
      <Card className="mb-4" bodyClass="grid gap-3 p-3 sm:grid-cols-[16rem_1fr]">
        <select className="input" value={wh} onChange={(e) => setWh(e.target.value)} aria-label="المستودع">
          <option value="">كل المستودعات</option>
          {whs.data?.map((w) => <option key={w.id} value={w.id}>{w.name} ({WAREHOUSE_TYPE[w.type]})</option>)}
        </select>
        <SearchInput value={search} onChange={setSearch} placeholder="بحث عن صنف" />
      </Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (rows.length === 0 ? <Card><EmptyState title="لا يوجد رصيد" hint="لا توجد كميات في هذا المستودع" icon="box" /></Card> : (
        <TableWrap tall>
          <table className="tbl">
            <thead><tr><th>المستودع</th><th>الرمز</th><th>الصنف</th><th className="n">الكمية</th><th className="n">متوسط التكلفة</th><th className="n">القيمة</th><th>أقرب انتهاء</th><th>الدفعات</th></tr></thead>
            <tbody>
              {rows.map((r) => {
                const k = `${r.warehouse_id}|${r.product_id}`;
                return (
                  <Fragment key={k}>
                    <tr className={r.batches?.length ? 'clickable' : ''} onClick={() => r.batches?.length && setOpen(open === k ? null : k)}>
                      <td className="text-muted">{r.warehouse_name}</td>
                      <td className="text-muted"><span className="num">{r.sku}</span></td>
                      <td className="font-medium">{r.product_name}</td>
                      <td className="n"><Qty v={r.qty} unit={r.base_unit} /></td>
                      <td className="n text-muted"><Money v={r.avg_cost ?? 0} /></td>
                      <td className="n"><Money v={r.value} /></td>
                      <td>{r.nearest_expiry ? <Badge tone={expiryTone(r.nearest_expiry)}><span className="num">{fmtDate(r.nearest_expiry)}</span></Badge> : <span className="text-faint">—</span>}</td>
                      <td className="text-xs text-brand-fg">{r.batches?.length ? `${r.batches.length} دفعة ${open === k ? '▲' : '▼'}` : ''}</td>
                    </tr>
                    {open === k && r.batches.map((b: any) => (
                      <tr key={b.batchId} className="bg-surface-2">
                        <td></td><td colSpan={2} className="text-xs text-muted">دفعة <span className="num font-medium text-fg">{b.batchNo}</span></td>
                        <td className="n text-xs"><span className="num">{fmtQty(b.qty)}</span></td><td></td><td></td>
                        <td className="text-xs">{b.expiryDate ? <Badge tone={expiryTone(b.expiryDate)}><span className="num">{fmtDate(b.expiryDate)}</span></Badge> : '—'}</td><td></td>
                      </tr>
                    ))}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot><tr><td colSpan={5}>إجمالي القيمة ({rows.length} سطر)</td><td className="n"><Money v={totalValue} /></td><td colSpan={2}></td></tr></tfoot>
          </table>
        </TableWrap>
      ))}
    </>
  );
}
