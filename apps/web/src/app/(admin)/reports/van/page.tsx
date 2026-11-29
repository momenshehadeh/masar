'use client';
import { useEffect, useState } from 'react';
import { Badge, Card, EmptyState, ErrorBox, Field, Loading, PageHeader, Qty, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { useWarehouses } from '@/lib/data';
import { fmtDate, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { toMilli } from '@/lib/money';

export default function VanReconciliationPage() {
  const whs = useWarehouses();
  const vans = (whs.data ?? []).filter((w) => w.type === 'van');
  const [van, setVan] = useState('');
  const [date, setDate] = useState(todayISO());
  useEffect(() => { if (!van && vans[0]) setVan(vans[0].id); }, [vans, van]);
  const { data, error, loading, reload } = useApi<any>(van ? `/reports/van-reconciliation${qs({ warehouseId: van, date })}` : null);
  const cols: Array<[string, string]> = [['opening', 'افتتاحي'], ['loaded', '+ محمّل'], ['sold', '− مباع'], ['returned', '+ مرتجع'], ['unloaded', '− مفرّغ'], ['other', '± أخرى'], ['closing', '= ختامي']];

  return (
    <>
      <PageHeader title="مطابقة السيارة" subtitle="الافتتاحي + المحمّل − المباع + المرتجع − المفرّغ ± أخرى = الختامي (بالوحدة الأساسية)" />
      <Card className="mb-4" bodyClass="grid gap-3 p-3 sm:grid-cols-[18rem_12rem]">
        <Field label="السيارة">
          <select className="input" value={van} onChange={(e) => setVan(e.target.value)}>
            {vans.map((v) => <option key={v.id} value={v.id}>{v.name}{v.rep_name && !v.name.includes(v.rep_name) ? ` — ${v.rep_name}` : ''}</option>)}
          </select>
        </Field>
        <Field label="التاريخ"><input type="date" className="input" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} /></Field>
      </Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.rows.length === 0 ? <Card><EmptyState title="لا توجد حركة لهذه السيارة" icon="truck" /></Card> : (
        <TableWrap tall>
          <table className="tbl">
            <thead><tr><th>الرمز</th><th>الصنف</th>{cols.map(([k, l]) => <th key={k} className="n">{l}</th>)}<th>التحقق</th></tr></thead>
            <tbody>
              {data.rows.map((r: any) => {
                const calc = toMilli(r.opening) + toMilli(r.loaded) - toMilli(r.sold) + toMilli(r.returned) - toMilli(r.unloaded) + toMilli(r.other);
                const ok = calc === toMilli(r.closing);
                return (
                  <tr key={r.sku}>
                    <td><span className="num text-muted">{r.sku}</span></td>
                    <td className="font-medium">{r.product_name} <span className="text-xs text-muted">({r.base_unit})</span></td>
                    {cols.map(([k]) => (
                      <td key={k} className={`n ${k === 'closing' ? 'font-semibold' : ''} ${toMilli(r[k]) === 0n && k !== 'closing' && k !== 'opening' ? 'text-faint' : ''}`}><Qty v={r[k]} /></td>
                    ))}
                    <td>{ok ? <Badge tone="ok">مطابق</Badge> : <Badge tone="bad">غير مطابق</Badge>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="border-t border-line px-4 py-2 text-xs text-muted">حتى نهاية يوم <span className="num">{fmtDate(data.date)}</span> · {data.currentBalanceProducts} صنف في رصيد السيارة الآن</div>
        </TableWrap>
      ))}
    </>
  );
}
