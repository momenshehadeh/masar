'use client';
import Link from 'next/link';
import { Card, EmptyState, ErrorBox, Loading, Money, PageHeader, TableWrap, useSort } from '@/components/ui';
import { useApi } from '@/lib/hooks';
import { milliToStr, toMilli } from '@/lib/money';

const COLS: Array<[string, string]> = [['not_due', 'غير مستحق'], ['d1_30', '1–30 يوم'], ['d31_60', '31–60 يوم'], ['d61_90', '61–90 يوم'], ['d90_plus', 'أكثر من 90']];

export default function ArAgingPage() {
  const { data, error, loading, reload } = useApi<any[]>('/reports/ar-aging');
  const { sorted, th } = useSort(data, { key: 'balance', dir: 'desc' }, ['balance', 'credit_limit', 'invoices_outstanding', 'unapplied_credits', ...COLS.map((c) => c[0])]);
  const total = (k: string) => milliToStr((data ?? []).reduce((a, r) => a + toMilli(r[k]), 0n));
  return (
    <>
      <PageHeader title="أعمار الذمم" subtitle="المتبقي على الفواتير الآجلة حسب أيام التأخير عن الاستحقاق، والأرصدة الدائنة غير الموزعة" />
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? <Card><EmptyState title="لا توجد ذمم قائمة" icon="check" /></Card> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {COLS.map(([k, l], i) => (
              <div key={k} className={`card p-3 ${i >= 3 ? 'border-bad/30' : ''}`}><div className="text-xs text-muted">{l}</div><Money v={total(k)} strong className={i >= 3 ? 'text-bad' : ''} /></div>
            ))}
            <div className="card p-3"><div className="text-xs text-muted">إجمالي الرصيد</div><Money v={total('balance')} strong cur /></div>
          </div>
          <TableWrap tall>
            <table className="tbl">
              <thead><tr>{th('name', 'العميل')}{th('rep_name', 'المندوب')}{th('credit_limit', 'الحد', 'n')}{COLS.map(([k, l]) => <th key={k} className="n">{l}</th>)}{th('unapplied_credits', 'دائن غير موزّع', 'n')}{th('balance', 'الرصيد', 'n')}</tr></thead>
              <tbody>
                {sorted.map((r: any) => (
                  <tr key={r.id}>
                    <td><Link href={`/customers/${r.id}`} className="font-medium hover:text-brand-fg hover:underline">{r.name}</Link><div className="num text-xs text-muted">{r.code}</div></td>
                    <td className="text-muted">{r.rep_name ?? '—'}</td>
                    <td className="n text-muted"><Money v={r.credit_limit} /></td>
                    {COLS.map(([k], i) => <td key={k} className="n">{toMilli(r[k]) === 0n ? <span className="text-faint">—</span> : <Money v={r[k]} className={i >= 3 ? 'font-semibold text-bad' : i >= 1 ? 'text-warn' : ''} />}</td>)}
                    <td className="n">{toMilli(r.unapplied_credits) === 0n ? <span className="text-faint">—</span> : <Money v={r.unapplied_credits} signed />}</td>
                    <td className="n font-semibold"><Money v={r.balance} signed /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={3}>الإجمالي ({data.length} عميل)</td>{COLS.map(([k]) => <td key={k} className="n"><Money v={total(k)} /></td>)}<td className="n"><Money v={total('unapplied_credits')} signed /></td><td className="n"><Money v={total('balance')} /></td></tr></tfoot>
            </table>
          </TableWrap>
        </>
      ))}
    </>
  );
}
