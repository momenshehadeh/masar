'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ResultCount, useColFilters } from '@/components/col-filter';
import { Badge, Card, EmptyState, ErrorBox, LinkButton, Loading, Money, PageHeader, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { milliToStr, toMilli } from '@/lib/money';
import { can } from '@/lib/roles';

export default function PurchasesPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [from, setFrom] = useState(todayISO(-90));
  const [to, setTo] = useState(todayISO());
  const { data, error, loading, reload } = useApi<any[]>(`/purchases${qs({ from, to })}`);
  const today = todayISO();
  const sign = (d: any) => (d.type === 'purchase_return' ? -1n : 1n);
  const flt = useColFilters(data, {
    number: (d) => d.number, date: (d) => fmtDate(d.doc_date), supplier: (d) => d.supplier_name, ref: (d) => d.reference, wh: (d) => d.warehouse_name,
    net: (d) => d.total_cost, tax: (d) => d.input_tax, total: (d) => d.total,
    status: (d) => (d.type === 'purchase_return' || d.outstanding === null ? '—' : toMilli(d.outstanding) === 0n ? 'مسددة' : d.due_date && String(d.due_date).slice(0, 10) < today ? 'متأخرة' : toMilli(d.paid) > 0n ? 'جزئي' : 'آجلة'),
  });
  const total = milliToStr(flt.rows.reduce((a, d) => a + sign(d) * toMilli(d.total), 0n));
  const outstanding = milliToStr(flt.rows.reduce((a, d) => a + toMilli(d.outstanding ?? 0), 0n));

  return (
    <>
      <PageHeader title="استلام البضاعة" subtitle="فواتير الموردين ومرتجعاتها على المستودع الرئيسي"
        actions={can(user?.role, 'purchasesCreate') && <>
          <LinkButton href="/purchases/return" icon="return">مرتجع مشتريات</LinkButton>
          <LinkButton href="/purchases/new" variant="primary" icon="plus">استلام بضاعة</LinkButton>
        </>} />
      <Card className="mb-4" bodyClass="grid gap-3 p-3 sm:grid-cols-2 lg:max-w-md">
        <label className="text-xs text-muted">من<input type="date" className="input mt-1" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-xs text-muted">إلى<input type="date" className="input mt-1" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? (
        <Card><EmptyState title="لا توجد مشتريات في هذه الفترة" icon="invoice"
          action={can(user?.role, 'purchasesCreate') && <LinkButton href="/purchases/new" variant="primary" icon="plus">استلام بضاعة</LinkButton>} /></Card>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="card p-3"><div className="text-xs text-muted">صافي المشتريات (مع الضريبة)</div><Money v={total} strong cur /></div>
            <div className="card p-3"><div className="text-xs text-muted">غير مسدد من هذه الفواتير</div><Money v={outstanding} strong cur className="text-warn" /></div>
          </div>
          <ResultCount shown={flt.rows.length} total={data.length} active={flt.active} clear={flt.clear} />
          <TableWrap tall>
            <table className="tbl">
              <thead><tr>{flt.th('number', 'الرقم')}{flt.th('date', 'التاريخ')}{flt.th('supplier', 'المورد', { select: true })}{flt.th('ref', 'فاتورة المورد')}{flt.th('wh', 'المستودع', { select: true })}{flt.th('net', 'قبل الضريبة', { n: true })}{flt.th('tax', 'الضريبة', { n: true })}{flt.th('total', 'الإجمالي', { n: true })}{flt.th('status', 'السداد', { select: true })}</tr></thead>
              <tbody>
                {flt.rows.map((d) => {
                  const ret = d.type === 'purchase_return';
                  const late = !ret && d.outstanding && toMilli(d.outstanding) > 0n && d.due_date && String(d.due_date).slice(0, 10) < today;
                  return (
                    <tr key={d.id} className="clickable" onClick={() => router.push(`/purchases/${d.id}`)}>
                      <td><span className="num font-medium">{d.number}</span>{ret && <Badge tone="accent" className="ms-2">مرتجع</Badge>}</td>
                      <td><span className="num text-muted">{fmtDate(d.doc_date)}</span></td>
                      <td className="font-medium">{d.supplier_name}</td>
                      <td><span className="num text-muted">{d.reference ?? '—'}</span></td>
                      <td className="text-muted">{d.warehouse_name}</td>
                      <td className="n"><Money v={ret ? `-${d.total_cost}` : d.total_cost} signed={ret} /></td>
                      <td className="n text-muted"><Money v={d.input_tax} /></td>
                      <td className="n font-semibold"><Money v={ret ? `-${d.total}` : d.total} signed={ret} /></td>
                      <td>
                        {ret || d.outstanding === null ? <span className="text-faint">—</span>
                          : toMilli(d.outstanding) === 0n ? <Badge tone="ok" dot>مسددة</Badge>
                          : late ? <Badge tone="bad">متأخرة · <Money v={d.outstanding} /></Badge>
                          : toMilli(d.paid) > 0n ? <Badge tone="warn">جزئي · <Money v={d.outstanding} /></Badge>
                          : <Badge tone="info">آجلة {d.due_date && <>حتى <span className="num">{fmtDate(d.due_date)}</span></>}</Badge>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot><tr><td colSpan={7}>الصافي ({flt.rows.length} مستند)</td><td className="n"><Money v={total} /></td><td /></tr></tfoot>
            </table>
          </TableWrap>
        </>
      ))}
    </>
  );
}
