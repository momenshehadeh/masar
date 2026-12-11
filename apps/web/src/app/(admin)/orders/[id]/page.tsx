'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, ErrorBox, Field, Loading, Modal, Money, PageHeader, TableWrap } from '@/components/ui';
import { errMsg, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtDateTime, fmtQty } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { can } from '@/lib/roles';
import { ORDER_STATUS } from '@/lib/labels';

export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const toast = useToast();
  const { data: o, error, loading, reload } = useApi<any>(`/orders/${id}`);
  const [cancel, setCancel] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  async function doCancel() {
    setBusy(true);
    try { await post(`/orders/${id}/cancel`, { reason }); toast.success('تم إلغاء الطلبية'); setCancel(false); reload(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader back="/orders" title={o ? <>طلبية <span className="num">{o.number}</span></> : 'الطلبية'} subtitle={o?.customer_name}
        actions={o && <>
          <Button size="sm" variant="secondary" icon="print" onClick={() => window.print()}>طباعة</Button>
          {o.status === 'open' && can(user?.role, 'ordersCancel') && <Button size="sm" variant="danger" onClick={() => setCancel(true)}>إلغاء الطلبية</Button>}
        </>} />
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !o ? <Loading /> : o && (
        <div className="space-y-5">
          <Card>
            <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
              <div><div className="text-xs text-muted">الحالة</div><Badge tone={ORDER_STATUS[o.status].tone}>{ORDER_STATUS[o.status].label}</Badge></div>
              <div><div className="text-xs text-muted">موعد التسليم</div><span className="num font-medium">{fmtDate(o.delivery_date)}</span></div>
              <div><div className="text-xs text-muted">المندوب</div>{o.rep_name}</div>
              <div><div className="text-xs text-muted">تاريخ الطلب</div><span className="num">{fmtDateTime(o.created_at)}</span></div>
              {o.invoice_id && <div><div className="text-xs text-muted">نُفذت بالفاتورة</div><Link href={`/invoices/${o.invoice_id}`} className="num font-medium text-brand-fg hover:underline">{o.invoice_number}</Link></div>}
              {o.cancel_reason && <div className="col-span-2"><div className="text-xs text-muted">سبب الإلغاء</div>{o.cancel_reason} {o.closed_by_name && <span className="text-xs text-muted">({o.closed_by_name})</span>}</div>}
              {o.notes && <div className="col-span-2"><div className="text-xs text-muted">ملاحظات</div>{o.notes}</div>}
            </div>
          </Card>
          <TableWrap>
            <table className="tbl">
              <thead><tr><th>#</th><th>الصنف</th><th className="n">الكمية</th><th className="n">السعر التقديري</th><th className="n">القيمة</th></tr></thead>
              <tbody>
                {o.lines.map((l: any) => (
                  <tr key={l.id}>
                    <td className="num text-muted">{l.line_no}</td>
                    <td><div className="font-medium">{l.product_name}</div><div className="text-xs text-muted num">{l.sku}</div></td>
                    <td className="n"><span className="num">{fmtQty(l.qty)}</span> {l.unit_name}</td>
                    <td className="n"><Money v={l.est_price} /></td>
                    <td className="n"><Money v={(Number(l.qty) * Number(l.est_price)).toFixed(3)} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={4}>القيمة التقديرية (قبل الخصم والضريبة)</td><td className="n"><Money v={o.est_total} /></td></tr></tfoot>
            </table>
          </TableWrap>
        </div>
      )}
      {cancel && (
        <Modal open onClose={() => setCancel(false)} title="إلغاء الطلبية"
          footer={<><Button variant="secondary" onClick={() => setCancel(false)}>رجوع</Button><Button variant="danger" loading={busy} disabled={reason.trim().length < 3} onClick={doCancel}>إلغاء الطلبية</Button></>}>
          <Field label="السبب" required><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </Modal>
      )}
    </>
  );
}
