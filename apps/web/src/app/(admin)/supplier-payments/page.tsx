'use client';
import Link from 'next/link';
import { useState } from 'react';
import { SupplierPayModal } from '@/components/purchases';
import { Badge, Button, Card, EmptyState, ErrorBox, Loading, Money, PageHeader, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtDateTime, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { PAY_METHOD } from '@/lib/labels';
import { milliToStr, toMilli } from '@/lib/money';
import { can } from '@/lib/roles';

export default function SupplierPaymentsPage() {
  const { user } = useAuth();
  const [from, setFrom] = useState(todayISO(-30));
  const [to, setTo] = useState(todayISO());
  const [open, setOpen] = useState(false);
  const { data, error, loading, reload } = useApi<any[]>(`/supplier-payments${qs({ from, to })}`);
  const total = milliToStr((data ?? []).reduce((a, p) => a + toMilli(p.amount), 0n));

  return (
    <>
      <PageHeader title="سندات الصرف للموردين" subtitle="الدفعات للموردين نقداً أو بحوالة أو بشيك"
        actions={can(user?.role, 'supplierPay') && <Button icon="plus" onClick={() => setOpen(true)}>سند صرف</Button>} />
      <Card className="mb-4" bodyClass="grid gap-3 p-3 sm:grid-cols-2">
        <label className="text-xs text-muted">من<input type="date" className="input mt-1" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-xs text-muted">إلى<input type="date" className="input mt-1" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? <Card><EmptyState title="لا توجد سندات صرف في هذه الفترة" icon="cash" /></Card> : (
        <TableWrap tall>
          <table className="tbl">
            <thead><tr><th>الرقم</th><th>التاريخ</th><th>المورد</th><th>الطريقة</th><th>الشيك / المرجع</th><th>بواسطة</th><th className="n">المبلغ</th></tr></thead>
            <tbody>
              {data.map((p) => (
                <tr key={p.id}>
                  <td><span className="num font-medium">{p.number}</span></td>
                  <td><span className="num text-muted">{fmtDateTime(p.paid_at)}</span></td>
                  <td><Link href={`/suppliers/${p.supplier_id}`} className="font-medium hover:text-brand-fg hover:underline">{p.supplier_name}</Link></td>
                  <td><Badge tone={p.method === 'cash' ? 'ok' : p.method === 'cheque' ? 'accent' : 'info'}>{PAY_METHOD[p.method]}</Badge></td>
                  <td className="text-xs">{p.cheque_no ? <><span className="num">{p.cheque_no}</span> · يستحق <span className="num">{fmtDate(p.cheque_due_date)}</span></> : p.reference ? <span className="num">{p.reference}</span> : '—'}</td>
                  <td className="text-muted">{p.created_by_name}</td>
                  <td className="n font-semibold"><Money v={p.amount} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={6}>المجموع ({data.length} سند)</td><td className="n"><Money v={total} /></td></tr></tfoot>
          </table>
        </TableWrap>
      ))}
      {open && <SupplierPayModal onClose={() => setOpen(false)} onDone={() => { setOpen(false); reload(); }} />}
    </>
  );
}
