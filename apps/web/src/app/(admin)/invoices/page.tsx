'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { EInvoiceBadge } from '@/components/invoice-doc';
import { Badge, Button, Card, EmptyState, ErrorBox, Loading, Money, PageHeader, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useReps } from '@/lib/data';
import { can } from '@/lib/roles';
import { fmtDateTime, todayISO } from '@/lib/format';
import { useApi, useDebounced } from '@/lib/hooks';
import { milliToStr, toMilli } from '@/lib/money';
import { PAYMENT_TYPE } from '@/lib/labels';

const PAGE = 100;

export default function InvoicesPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [from, setFrom] = useState(todayISO(-30));
  const [to, setTo] = useState(todayISO());
  const [repId, setRep] = useState('');
  const [customerId, setCustomer] = useState('');
  const [paymentType, setPT] = useState('');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const s = useDebounced(search);
  const reps = useReps();
  const customers = useApi<any[]>('/customers');
  const { data, error, loading, reload } = useApi<any[]>(`/invoices${qs({ from, to, repId, customerId, paymentType, search: s, limit: PAGE, offset })}`);
  const sum = (k: string) => milliToStr((data ?? []).reduce((a, r) => a + toMilli(r[k]), 0n));
  const filtered = !!(repId || customerId || paymentType || search);
  const reset = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setOffset(0); };

  return (
    <>
      <PageHeader title="فواتير المبيعات" subtitle="فواتير المندوبين من التطبيق، والفواتير اليدوية من المحاسب"
        actions={can(user?.role, 'invoicesEdit') && <Link href="/invoices/new"><Button icon="plus">فاتورة يدوية</Button></Link>} />
      <Card className="mb-4" bodyClass="grid gap-3 p-3 sm:grid-cols-2 lg:max-w-md">
        <label className="text-xs text-muted">من<input type="date" className="input mt-1" value={from} onChange={(e) => reset(setFrom)(e.target.value)} /></label>
        <label className="text-xs text-muted">إلى<input type="date" className="input mt-1" value={to} onChange={(e) => reset(setTo)(e.target.value)} /></label>
      </Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 && !filtered ? <Card><EmptyState title="لا توجد فواتير في هذه الفترة" icon="invoice" /></Card> : (
        <>
          <TableWrap tall>
            <table className="tbl">
              <thead>
                <tr>
                  <th><div>الرقم</div><input className={`th-filter ${search ? 'on' : ''}`} value={search} onChange={(e) => reset(setSearch)(e.target.value)} placeholder="رقم أو اسم" aria-label="بحث برقم الفاتورة أو اسم العميل" /></th>
                  <th>التاريخ</th>
                  <th><div>العميل</div><select className={`th-filter ${customerId ? 'on' : ''}`} value={customerId} onChange={(e) => reset(setCustomer)(e.target.value)} aria-label="فلترة العميل"><option value="">الكل</option>{customers.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></th>
                  <th><div>المندوب</div><select className={`th-filter ${repId ? 'on' : ''}`} value={repId} onChange={(e) => reset(setRep)(e.target.value)} aria-label="فلترة المندوب"><option value="">الكل</option>{reps.data?.map((r) => <option key={r.id} value={r.id}>{r.full_name}</option>)}</select></th>
                  <th><div>الدفع</div><select className={`th-filter ${paymentType ? 'on' : ''}`} value={paymentType} onChange={(e) => reset(setPT)(e.target.value)} aria-label="فلترة الدفع"><option value="">الكل</option><option value="cash">نقدي</option><option value="credit">آجل</option></select></th>
                  <th className="n">الصافي</th><th className="n">الضريبة</th><th className="n">المجموع</th><th className="n">المدفوع</th><th>الفوترة</th>
                </tr>
              </thead>
              <tbody>
                {data.map((i) => (
                  <tr key={i.id} className={`clickable ${i.cancelled_at ? 'opacity-60' : ''}`} onClick={() => router.push(`/invoices/${i.id}`)}>
                    <td><span className="num font-medium text-brand-fg">{i.number}</span></td>
                    <td><span className="num text-muted">{fmtDateTime(i.issued_at)}</span></td>
                    <td className="max-w-[14rem] truncate font-medium">{i.customer_name}{i.outside_geofence && <Badge tone="warn" className="ms-1">خارج النطاق</Badge>}{i.source === 'manual' && <Badge className="ms-1">يدوية</Badge>}{i.cancelled_at && <Badge tone="bad" className="ms-1">{i.replaced_by_invoice_id ? 'معدّلة' : 'ملغاة'}</Badge>}</td>
                    <td className="text-muted">{i.rep_name}</td>
                    <td><Badge tone={i.payment_type === 'cash' ? 'brand' : 'accent'}>{PAYMENT_TYPE[i.payment_type]}</Badge></td>
                    <td className="n"><Money v={i.net_total} /></td>
                    <td className="n text-muted"><Money v={i.tax_total} /></td>
                    <td className="n font-semibold"><Money v={i.total} /></td>
                    <td className="n">{i.payment_type === 'credit' ? <Money v={i.paid} className={toMilli(i.paid) >= toMilli(i.total) ? 'text-ok' : ''} /> : <span className="text-faint">—</span>}</td>
                    <td><EInvoiceBadge status={i.einvoice_status} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td colSpan={5}>المجموع ({data.length} فاتورة في هذه الصفحة)</td><td className="n"><Money v={sum('net_total')} /></td><td className="n"><Money v={sum('tax_total')} /></td><td className="n"><Money v={sum('total')} /></td><td colSpan={2}></td></tr>
              </tfoot>
            </table>
          </TableWrap>
          <div className="mt-3 flex items-center justify-between text-sm text-muted">
            <span>عرض <span className="num">{data.length ? offset + 1 : 0}–{offset + data.length}</span>{filtered && <button type="button" className="ms-3 text-xs font-medium text-brand-fg hover:underline" onClick={() => { setRep(''); setCustomer(''); setPT(''); setSearch(''); setOffset(0); }}>مسح الفلترة</button>}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>السابق</Button>
              <Button size="sm" variant="secondary" disabled={data.length < PAGE} onClick={() => setOffset(offset + PAGE)}>التالي</Button>
            </div>
          </div>
        </>
      ))}
    </>
  );
}
