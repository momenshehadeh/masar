'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import { ResultCount, useColFilters } from '@/components/col-filter';
import { Combobox } from '@/components/combobox';
import { DateRange } from '@/components/date-range';
import { Badge, Button, Card, EmptyState, ErrorBox, Loading, PageHeader, Qty, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useProducts, useWarehouses } from '@/lib/data';
import { fmtDate, fmtDateTime, fmtQty, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { MOVEMENT_TYPE } from '@/lib/labels';
import { milliToStr, toMilli } from '@/lib/money';
import { cartonText } from '@/lib/pack';
import { can } from '@/lib/roles';
import { downloadXlsx } from '@/lib/xlsx';

const docHref = (m: any) => (m.doc_type === 'invoice' ? `/invoices/${m.doc_id}`
  : ['return', 'damage', 'invoice_cancel'].includes(m.doc_type) ? `/returns/${m.doc_id}` : `/stock/documents/${m.doc_id}`);
const isIn = (m: any) => toMilli(m.qty) > 0n;
const abs = (q: string) => q.replace(/^-/, '');
const cartons = (m: any) => cartonText(abs(m.qty), m.carton_factor, m.carton_unit, m.base_unit);

function Movements() {
  const params = useSearchParams();
  const { user } = useAuth();
  const canOpen = (m: any) => m.doc_type !== 'invoice' || can(user?.role, 'salesView');
  const whs = useWarehouses();
  const products = useProducts();
  const [productId, setProduct] = useState(params.get('product') ?? '');
  const [wh, setWh] = useState(params.get('wh') ?? '');
  const [range, setRange] = useState({ from: todayISO(-29), to: todayISO() });
  const { data, error, loading, reload } = useApi<{ rows: any[]; truncated: boolean }>(range.from && range.to ? `/stock/movements${qs({ ...range, productId, warehouseId: wh })}` : null);
  const flt = useColFilters(data?.rows, {
    date: (m) => fmtDateTime(m.created_at), dir: (m) => (isIn(m) ? 'دخول' : 'خروج'), name: (m) => `${m.product_name} ${m.sku}`, qty: (m) => fmtQty(abs(m.qty)), carton: (m) => cartons(m),
    wh: (m) => m.warehouse_name, type: (m) => MOVEMENT_TYPE[m.doc_type] ?? m.doc_type, party: (m) => m.party, doc: (m) => m.doc_number, batch: (m) => m.batch_no, user: (m) => m.user_name,
  });
  const sums = useMemo(() => flt.rows.reduce((a, m) => { const q = toMilli(m.qty); return q > 0n ? { ...a, in: a.in + q } : { ...a, out: a.out - q }; }, { in: 0n, out: 0n }), [flt.rows]);
  const p = products.data?.find((x) => x.id === productId);

  const exportFile = () => downloadXlsx(`حركات-الأصناف-${range.from}-${range.to}`, 'حركات الأصناف', [
    { title: 'التاريخ', type: 'date', width: 12, get: (m: any) => fmtDate(m.created_at).split('/').reverse().join('-') }, { title: 'الحركة', width: 9, get: (m) => (isIn(m) ? 'دخول' : 'خروج') },
    { title: 'رمز الصنف', get: (m) => m.sku }, { title: 'الصنف', width: 28, get: (m) => m.product_name },
    { title: 'الكمية الداخلة', type: 'number', get: (m) => (isIn(m) ? m.qty : null) }, { title: 'الكمية الخارجة', type: 'number', get: (m) => (isIn(m) ? null : abs(m.qty)) },
    { title: 'الوحدة', width: 9, get: (m) => m.base_unit }, { title: 'بالكرتون', width: 20, get: cartons },
    { title: 'المستودع', width: 20, get: (m) => m.warehouse_name }, { title: 'السبب', width: 18, get: (m) => MOVEMENT_TYPE[m.doc_type] ?? m.doc_type }, { title: 'من / إلى', width: 26, get: (m) => m.party },
    { title: 'المستند', get: (m) => m.doc_number }, { title: 'الدفعة', get: (m) => m.batch_no }, { title: 'بواسطة', get: (m) => m.user_name },
  ], flt.rows, [`حركات الأصناف${p ? ` — ${p.name}` : ''}`, `المدة من ${fmtDate(range.from)} إلى ${fmtDate(range.to)}`]);

  return (
    <>
      <PageHeader back="/stock" title="حركات الأصناف" subtitle="متى دخل الصنف ومتى طلع، من وين ولوين، وبأي كمية"
        actions={<Button icon="download" variant="secondary" disabled={!flt.rows.length} onClick={exportFile}>تنزيل إكسل</Button>} />
      <Card className="mb-4" bodyClass="space-y-3 p-3">
        <DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
        <div className="grid gap-3 sm:grid-cols-[1fr_16rem]">
          <Combobox items={[{ id: '', label: 'كل الأصناف' }, ...(products.data ?? []).map((x) => ({ id: x.id, label: x.name, sub: x.sku, search: [x.sap_code, x.barcode, ...(x.units ?? []).map((u) => u.barcode)].filter(Boolean).join(' ') }))]}
            value={productId} onChange={setProduct} placeholder="كل الأصناف" ariaLabel="الصنف" />
          <select className="input" value={wh} onChange={(e) => setWh(e.target.value)} aria-label="المستودع">
            <option value="">كل المستودعات</option>
            {whs.data?.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </div>
      </Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.rows.length === 0 ? <Card><EmptyState title="ما في حركات بهالمدة" hint="وسّع المدة أو اختار «كل المستودعات»" icon="refresh" /></Card> : (
        <>
          {productId && (
            <div className="mb-4 grid grid-cols-2 gap-3 sm:max-w-xl sm:grid-cols-3">
              <div className="card p-3"><div className="text-xs text-muted">دخل خلال المدة</div><Qty v={milliToStr(sums.in)} unit={p?.base_unit} className="font-bold text-ok" /></div>
              <div className="card p-3"><div className="text-xs text-muted">طلع خلال المدة</div><Qty v={milliToStr(sums.out)} unit={p?.base_unit} className="font-bold text-bad" /></div>
              <div className="card p-3"><div className="text-xs text-muted">الرصيد بآخر المدة</div><Qty v={data.rows[0].balance} unit={p?.base_unit} className="font-bold" /></div>
            </div>
          )}
          {data.truncated && <div className="mb-3 rounded-lg bg-warn-soft p-3 text-sm">الحركات كثيرة: ظاهر أحدث 1000 حركة بس. اختار صنف أو مدة أقصر لتشوف الكل.</div>}
          <ResultCount shown={flt.rows.length} total={data.rows.length} active={flt.active} clear={flt.clear} />
          <TableWrap tall>
            <table className="tbl">
              <thead><tr>
                {flt.th('date', 'التاريخ')}{flt.th('dir', 'الحركة', { select: true })}{!productId && flt.th('name', 'الصنف')}{flt.th('qty', 'الكمية', { n: true })}{flt.th('carton', 'كرتون')}{productId && <th className="n">الرصيد بعدها</th>}
                {flt.th('wh', 'المستودع', { select: true })}{flt.th('type', 'السبب', { select: true })}{flt.th('party', 'من / إلى')}{flt.th('doc', 'المستند')}{flt.th('batch', 'الدفعة')}{flt.th('user', 'بواسطة', { select: true })}
              </tr></thead>
              <tbody>
                {flt.rows.map((m) => (
                  <tr key={m.id}>
                    <td><span className="num">{fmtDateTime(m.created_at)}</span></td>
                    <td>{isIn(m) ? <Badge tone="ok">دخول</Badge> : <Badge tone="bad">خروج</Badge>}</td>
                    {!productId && <td><div className="font-medium">{m.product_name}</div><div className="num text-xs text-muted">{m.sku}</div></td>}
                    <td className={`n font-semibold ${isIn(m) ? 'text-ok' : 'text-bad'}`}><Qty v={abs(m.qty)} unit={m.base_unit} /></td>
                    <td className="whitespace-nowrap text-xs">{cartons(m) || '—'}</td>
                    {productId && <td className="n"><span className="num">{fmtQty(m.balance)}</span></td>}
                    <td className="text-muted">{m.warehouse_name}</td>
                    <td>{MOVEMENT_TYPE[m.doc_type] ?? m.doc_type}</td>
                    <td className="max-w-[16rem] truncate font-medium">{m.party ?? '—'}</td>
                    <td>{m.doc_number && canOpen(m) ? <Link href={docHref(m)} className="num text-brand-fg hover:underline">{m.doc_number}</Link> : <span className="num">{m.doc_number ?? '—'}</span>}</td>
                    <td><span className="num text-xs text-muted">{m.batch_no ?? '—'}</span></td>
                    <td className="text-xs text-muted">{m.user_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </>
      ))}
    </>
  );
}

export default function MovementsPage() {
  return <Suspense><Movements /></Suspense>;
}
