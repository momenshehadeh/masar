'use client';
import { useState } from 'react';
import { ResultCount, useColFilters } from '@/components/col-filter';
import { DateRange } from '@/components/date-range';
import { Button, Card, EmptyState, ErrorBox, Loading, PageHeader, Qty, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { useWarehouses } from '@/lib/data';
import { fmtDate, fmtQty, monthStartISO, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { cartonText } from '@/lib/pack';
import { downloadXlsx } from '@/lib/xlsx';

/** تاريخ اليوم بتوقيت عمّان YYYY-MM-DD */
const iso = (v: string | null) => (v ? fmtDate(v).split('/').reverse().join('-') : null);

export default function StockReportPage() {
  const whs = useWarehouses();
  const [wh, setWh] = useState('');
  const [range, setRange] = useState({ from: monthStartISO(), to: todayISO() });
  const { data, error, loading, reload } = useApi<any[]>(range.from && range.to ? `/stock/report${qs({ ...range, warehouseId: wh })}` : null);
  const d = (v: string | null) => (v ? fmtDate(v) : '');
  const flt = useColFilters(data, {
    name: (r) => `${r.product_name} ${r.sku} ${r.batch_no ?? ''}`, supplier: (r) => r.supplier_name, supplied: (r) => d(r.supplied_at), available: (r) => fmtQty(r.available),
    withdrawn: (r) => fmtQty(r.withdrawn), production: (r) => d(r.production_date), issued: (r) => d(r.issued_at),
  });
  const whName = whs.data?.find((w) => w.id === wh)?.name ?? 'كل المستودعات';
  const box = (r: any, q: string) => cartonText(q, r.carton_factor, r.carton_unit, r.base_unit);

  const exportFile = () => downloadXlsx(`تقرير-المخزون-${range.from}-${range.to}`, 'تقرير المخزون', [
    { title: 'رمز الصنف', width: 14, get: (r: any) => r.sku }, { title: 'الصنف', width: 30, get: (r) => r.product_name }, { title: 'الدفعة', width: 14, get: (r) => r.batch_no },
    { title: 'المورد', width: 24, get: (r) => r.supplier_name }, { title: 'تاريخ التوريد', type: 'date', width: 14, get: (r) => iso(r.supplied_at) },
    { title: 'الكمية المتوفرة', type: 'number', get: (r) => r.available }, { title: 'المتوفر بالكرتون', width: 22, get: (r) => box(r, r.available) },
    { title: 'المسحوب خلال المدة', type: 'number', width: 19, get: (r) => r.withdrawn }, { title: 'الوحدة', width: 9, get: (r) => r.base_unit },
    { title: 'تاريخ الإنتاج', type: 'date', width: 14, get: (r) => iso(r.production_date) }, { title: 'تاريخ الإصدار', type: 'date', width: 14, get: (r) => iso(r.issued_at) },
  ], flt.rows, ['تقرير المخزون', `المدة من ${fmtDate(range.from)} إلى ${fmtDate(range.to)} · ${whName}`]);

  return (
    <>
      <PageHeader back="/stock" title="تقرير المخزون" subtitle="اختار المدة أول، وبعدها نزّل التقرير على إكسل"
        actions={<Button icon="download" disabled={!flt.rows.length} onClick={exportFile}>تنزيل إكسل</Button>} />
      <Card className="mb-4" bodyClass="flex flex-wrap items-center gap-3 p-3">
        <DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
        <select className="input h-9 min-h-0 w-56 py-1" value={wh} onChange={(e) => setWh(e.target.value)} aria-label="المستودع">
          <option value="">كل المستودعات</option>
          {whs.data?.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? <Card><EmptyState title="ما في مخزون ولا حركات بهالمدة" icon="chart" /></Card> : (
        <>
          <ResultCount shown={flt.rows.length} total={data.length} active={flt.active} clear={flt.clear} />
          <TableWrap tall>
            <table className="tbl">
              <thead><tr>
                {flt.th('name', 'الصنف')}{flt.th('supplier', 'المورد', { select: true })}{flt.th('supplied', 'تاريخ التوريد')}{flt.th('available', 'الكمية المتوفرة', { n: true })}
                {flt.th('withdrawn', 'المسحوب خلال المدة', { n: true })}{flt.th('production', 'تاريخ الإنتاج')}{flt.th('issued', 'تاريخ الإصدار')}
              </tr></thead>
              <tbody>
                {flt.rows.map((r) => (
                  <tr key={`${r.product_id}|${r.batch_no ?? ''}`}>
                    <td><div className="font-medium">{r.product_name}</div><div className="text-xs text-muted"><span className="num">{r.sku}</span>{r.batch_no && <> · دفعة <span className="num">{r.batch_no}</span></>}</div></td>
                    <td>{r.supplier_name ?? '—'}</td>
                    <td><span className="num">{fmtDate(r.supplied_at)}</span></td>
                    <td className="n"><Qty v={r.available} unit={r.base_unit} className="font-semibold" /><div className="text-xs text-muted">{box(r, r.available)}</div></td>
                    <td className="n"><Qty v={r.withdrawn} unit={r.base_unit} className={Number(r.withdrawn) ? 'font-semibold' : 'text-faint'} />{Number(r.withdrawn) > 0 && <div className="text-xs text-muted">{box(r, r.withdrawn)}</div>}</td>
                    <td><span className="num">{fmtDate(r.production_date)}</span></td>
                    <td><span className="num">{fmtDate(r.issued_at)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <p className="mt-2 text-xs text-muted">«الكمية المتوفرة» هي الرصيد الآن. «تاريخ الإصدار» آخر مرة طلع فيها الصنف خلال المدة. {wh ? 'المسحوب بيشمل كل ما طلع من هذا المستودع.' : 'مع «كل المستودعات» ما بينحسب النقل الداخلي بين المستودعات والسيارات.'}</p>
        </>
      ))}
    </>
  );
}
