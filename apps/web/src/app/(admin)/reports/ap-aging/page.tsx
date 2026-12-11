'use client';
import Link from 'next/link';
import { Card, EmptyState, ErrorBox, Loading, Money, PageHeader, TableWrap, useSort } from '@/components/ui';
import { useApi } from '@/lib/hooks';
import { milliToStr, toMilli } from '@/lib/money';

const COLS: Array<[string, string]> = [['current', 'غير مستحق'], ['d30', '1–30 يوم'], ['d60', '31–60 يوم'], ['d90', '61–90 يوم'], ['over90', 'أكثر من 90']];

export default function ApAgingPage() {
  const { data, error, loading, reload } = useApi<any[]>('/reports/ap-aging');
  const { sorted, th } = useSort(data, { key: 'total', dir: 'desc' }, ['total', ...COLS.map((c) => c[0])]);
  const total = (k: string) => milliToStr((data ?? []).reduce((a, r) => a + toMilli(r[k]), 0n));
  return (
    <>
      <PageHeader title="أعمار ذمم الموردين" subtitle="المستحق للموردين حسب أيام التأخير عن تاريخ استحقاق فواتير الشراء" />
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? <Card><EmptyState title="لا توجد مستحقات للموردين" icon="check" /></Card> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {COLS.map(([k, l], i) => (
              <div key={k} className={`card p-3 ${i >= 3 ? 'border-bad/30' : ''}`}><div className="text-xs text-muted">{l}</div><Money v={total(k)} strong className={i >= 3 ? 'text-bad' : ''} /></div>
            ))}
            <div className="card p-3"><div className="text-xs text-muted">إجمالي المستحق</div><Money v={total('total')} strong cur /></div>
          </div>
          <TableWrap tall>
            <table className="tbl">
              <thead><tr>{th('name', 'المورد')}{COLS.map(([k, l]) => <th key={k} className="n">{l}</th>)}{th('total', 'الإجمالي', 'n')}</tr></thead>
              <tbody>
                {sorted.map((r: any) => (
                  <tr key={r.id}>
                    <td><Link href={`/suppliers/${r.id}`} className="font-medium hover:text-brand-fg hover:underline">{r.name}</Link><div className="num text-xs text-muted">{r.code}</div></td>
                    {COLS.map(([k], i) => <td key={k} className="n">{toMilli(r[k]) === 0n ? <span className="text-faint">—</span> : <Money v={r[k]} className={i >= 3 ? 'font-semibold text-bad' : i >= 1 ? 'text-warn' : ''} />}</td>)}
                    <td className="n font-semibold"><Money v={r.total} signed /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td>الإجمالي ({data.length} مورد)</td>{COLS.map(([k]) => <td key={k} className="n"><Money v={total(k)} /></td>)}<td className="n"><Money v={total('total')} /></td></tr></tfoot>
            </table>
          </TableWrap>
        </>
      ))}
    </>
  );
}
