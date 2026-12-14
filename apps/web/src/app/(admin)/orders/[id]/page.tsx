'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, ErrorBox, Field, Loading, Modal, Money, PageHeader, TableWrap } from '@/components/ui';
import { errMsg, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useWarehouses } from '@/lib/data';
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
  const [busy, setBusy] = useState<string | null>(null);
  const [fulfill, setFulfill] = useState(false);
  const [qtys, setQtys] = useState<Record<string, string>>({});
  const [wh, setWh] = useState('');
  const warehouses = useWarehouses();
  const mains = (warehouses.data ?? []).filter((w: any) => w.type === 'main' && w.is_active !== false);

  async function act(key: string, fn: () => Promise<any>, ok: string) {
    setBusy(key);
    try { await fn(); toast.success(ok); setCancel(false); setFulfill(false); reload(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(null); }
  }
  function openFulfill() {
    setQtys(Object.fromEntries(o.lines.map((l: any) => [l.id, String(Number(l.qty))])));
    setWh(mains[0]?.id ?? '');
    setFulfill(true);
  }

  const isWarehouse = o?.fulfill_from === 'warehouse';
  const closable = o && ['open', 'pending_approval'].includes(o.status);

  return (
    <>
      <PageHeader back="/orders" title={o ? <>طلبية <span className="num">{o.number}</span></> : 'الطلبية'} subtitle={o?.customer_name}
        actions={o && <>
          <Button size="sm" variant="secondary" icon="print" onClick={() => window.print()}>طباعة</Button>
          {o.status === 'pending_approval' && can(user?.role, 'ordersApprove') && (
            <Button size="sm" variant="success" icon="check" loading={busy === 'approve'} onClick={() => act('approve', () => post(`/orders/${id}/approve`, {}), 'تمت الموافقة على الطلبية')}>موافقة</Button>
          )}
          {o.status === 'open' && isWarehouse && can(user?.role, 'ordersFulfill') && <Button size="sm" icon="truck" onClick={openFulfill}>تنفيذ من المستودع</Button>}
          {closable && can(user?.role, 'ordersCancel') && <Button size="sm" variant="danger" onClick={() => setCancel(true)}>{o.status === 'pending_approval' ? 'رفض' : 'إلغاء الطلبية'}</Button>}
        </>} />
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !o ? <Loading /> : o && (
        <div className="space-y-5">
          {o.status === 'pending_approval' && (
            <div className="rounded-lg border border-accent/30 bg-accent-soft p-4 text-sm">
              <div className="font-semibold">الطلبية بانتظار موافقة المدير</div>
              <div className="mt-1">{o.approval_reason}</div>
              <div className="mt-2 text-xs text-muted">رصيد العميل الحالي <Money v={o.customer_balance} cur /> · سقف الدين <Money v={o.credit_limit} cur /></div>
            </div>
          )}
          <Card>
            <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
              <div><div className="text-xs text-muted">الحالة</div><Badge tone={ORDER_STATUS[o.status].tone}>{ORDER_STATUS[o.status].label}</Badge></div>
              <div><div className="text-xs text-muted">النوع</div>{isWarehouse ? 'مندوب ذمم: آجل من المستودع' : 'كاش فان: من السيارة'}</div>
              <div><div className="text-xs text-muted">موعد التسليم</div><span className="num font-medium">{fmtDate(o.delivery_date)}</span></div>
              <div><div className="text-xs text-muted">المندوب</div>{o.rep_name}</div>
              <div><div className="text-xs text-muted">تاريخ الطلب</div><span className="num">{fmtDateTime(o.created_at)}</span></div>
              {o.approved_by_name && <div><div className="text-xs text-muted">وافق عليها</div>{o.approved_by_name} <span className="num text-xs text-muted">{fmtDateTime(o.approved_at)}</span></div>}
              {o.invoice_id && <div><div className="text-xs text-muted">نُفذت بالفاتورة</div><Link href={`/invoices/${o.invoice_id}`} className="num font-medium text-brand-fg hover:underline">{o.invoice_number}</Link></div>}
              {o.cancel_reason && <div className="col-span-2"><div className="text-xs text-muted">{o.approved_by_name || o.status !== 'cancelled' ? 'سبب الإلغاء' : 'سبب الإلغاء / الرفض'}</div>{o.cancel_reason} {o.closed_by_name && <span className="text-xs text-muted">({o.closed_by_name})</span>}</div>}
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
        <Modal open onClose={() => setCancel(false)} title={o?.status === 'pending_approval' ? 'رفض الطلبية' : 'إلغاء الطلبية'}
          footer={<><Button variant="secondary" onClick={() => setCancel(false)}>رجوع</Button><Button variant="danger" loading={busy === 'cancel'} disabled={reason.trim().length < 3} onClick={() => act('cancel', () => post(`/orders/${id}/cancel`, { reason }), 'تم إلغاء الطلبية')}>{o?.status === 'pending_approval' ? 'رفض' : 'إلغاء الطلبية'}</Button></>}>
          <Field label="السبب" required hint="بيوصل للمندوب"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </Modal>
      )}
      {fulfill && o && (
        <Modal open onClose={() => setFulfill(false)} title={<>تنفيذ الطلبية <span className="num">{o.number}</span></>} wide
          footer={<><Button variant="secondary" onClick={() => setFulfill(false)}>رجوع</Button>
            <Button icon="check" loading={busy === 'fulfill'} disabled={!wh || !Object.values(qtys).some((q) => Number(q) > 0)}
              onClick={() => act('fulfill', () => post(`/orders/${id}/fulfill`, {
                warehouseId: wh, lines: o.lines.map((l: any) => ({ productId: l.product_id, unitId: l.unit_id, qty: Number(qtys[l.id] || 0) })),
              }), 'تم التنفيذ وإصدار الفاتورة الآجلة')}>تجهيز وإصدار الفاتورة</Button></>}>
          <div className="space-y-4">
            <p className="text-sm text-muted">البضاعة بتطلع من المستودع، وبتنعمل فاتورة <b>آجلة</b> على حساب العميل باسم المندوب. إذا في صنف ناقص، نزّل كميته (أو صفّرها).</p>
            <Field label="من المستودع" required>
              <select className="input" value={wh} onChange={(e) => setWh(e.target.value)}>
                {mains.map((w: any) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </Field>
            <TableWrap>
              <table className="tbl">
                <thead><tr><th>الصنف</th><th className="n">المطلوب</th><th className="n">المجهّز</th></tr></thead>
                <tbody>
                  {o.lines.map((l: any) => (
                    <tr key={l.id}>
                      <td><div className="font-medium">{l.product_name}</div><div className="text-xs text-muted">{l.unit_name}</div></td>
                      <td className="n"><span className="num">{fmtQty(l.qty)}</span></td>
                      <td className="n"><input className="input h-9 w-24 text-center" dir="ltr" type="number" min={0} max={Number(l.qty)} step="any" value={qtys[l.id] ?? ''}
                        onChange={(e) => setQtys({ ...qtys, [l.id]: e.target.value })} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </div>
        </Modal>
      )}
    </>
  );
}
