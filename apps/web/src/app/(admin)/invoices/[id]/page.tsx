'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { InvoiceDocument } from '@/components/invoice-doc';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, ErrorBox, Field, Loading, Modal, Money, PageHeader } from '@/components/ui';
import { errMsg, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime, fmtDecimal } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { milliToStr, toMilli } from '@/lib/money';
import { can } from '@/lib/roles';

function CancelModal({ inv, onClose, onDone }: { inv: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    setBusy(true); setError(null);
    try {
      const r = await post(`/invoices/${inv.id}/cancel`, { reason });
      toast.success(`انلغت الفاتورة بالإشعار الدائن ${r.creditNote}`);
      onDone();
    } catch (e) { setError(errMsg(e)); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title={<>إلغاء الفاتورة <span className="num">{inv.number}</span></>}
      footer={<><Button variant="secondary" onClick={onClose}>رجوع</Button><Button variant="danger" loading={busy} disabled={reason.trim().length < 3} onClick={go}>تأكيد الإلغاء</Button></>}>
      <div className="space-y-3 text-sm">
        {error && <ErrorBox message={error} />}
        <p>الفاتورة ما بتنحذف. بيصدر عليها <b>إشعار دائن كامل</b> بقيمة <Money v={inv.total} cur />: البضاعة بترجع لـ {inv.warehouse_name}، والقيد بينعكس.</p>
        {inv.einvoice_status === 'accepted'
          ? <p className="text-warn">الفاتورة مقبولة بنظام الفوترة الوطني، فالإشعار الدائن رح ينبعت إله كمان.</p>
          : <p className="text-muted">الفاتورة لسا ما انبعتت لنظام الفوترة الوطني، فرح تنشال من طابور الإرسال.</p>}
        <Field label="سبب الإلغاء" required><input className="input" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

function XmlModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, error } = useApi<{ xml: string }>(`/einvoice/xml/invoice/${id}`);
  return (
    <Modal open wide onClose={onClose} title="الفاتورة بصيغة جوفوترة (UBL 2.1)">
      {error ? <ErrorBox message={error} /> : !data ? <Loading rows={6} /> : (
        <pre dir="ltr" className="max-h-[60vh] overflow-auto rounded bg-surface-2 p-3 text-left text-xs">{data.xml}</pre>
      )}
    </Modal>
  );
}

export default function InvoicePage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { data: inv, error, loading, reload } = useApi<any>(`/invoices/${id}`);
  const [cancel, setCancel] = useState(false);
  const [xml, setXml] = useState(false);
  if (error) return <ErrorBox message={error} />;
  if (loading || !inv) return <Loading rows={8} />;
  const profit = milliToStr(toMilli(inv.net_total) - toMilli(inv.cost_total));
  const editable = can(user?.role, 'invoicesEdit') && !inv.cancelled_at;
  return (
    <>
      <PageHeader back="/invoices" title={<>فاتورة <span className="num">{inv.number}</span>{inv.cancelled_at && <Badge tone="bad" className="ms-2">ملغاة</Badge>}{inv.source === 'manual' && <Badge tone="neutral" className="ms-2">يدوية</Badge>}</>}
        subtitle={inv.customer_name}
        actions={<div className="flex flex-wrap gap-2">
          {editable && <Link href={`/invoices/new?replace=${inv.id}`}><Button variant="secondary" icon="edit">تعديل</Button></Link>}
          {editable && <Button variant="danger" icon="ban" onClick={() => setCancel(true)}>إلغاء</Button>}
          {can(user?.role, 'einvoice') && <Button variant="ghost" onClick={() => setXml(true)}>XML</Button>}
          <Button icon="print" onClick={() => window.print()}>طباعة</Button>
        </div>} />
      {(inv.cancelled_at || inv.replaces_number) && (
        <Card className="no-print mb-4" bodyClass="space-y-1 p-3 text-sm">
          {inv.cancelled_at && (
            <p className="text-bad">
              {inv.replaced_by_number ? 'انعدّلت' : 'انلغت'} بتاريخ <span className="num">{fmtDateTime(inv.cancelled_at)}</span> من {inv.cancelled_by_name ?? '—'}
              {' '}بالإشعار الدائن <span className="num">{inv.cancel_credit_note}</span>. السبب: {inv.cancel_reason}
              {inv.replaced_by_invoice_id && <> — الفاتورة الجديدة <Link className="num font-medium text-brand-fg hover:underline" href={`/invoices/${inv.replaced_by_invoice_id}`}>{inv.replaced_by_number}</Link></>}
            </p>
          )}
          {inv.replaces_number && <p className="text-muted">هذه الفاتورة بدل الفاتورة <Link className="num font-medium text-brand-fg hover:underline" href={`/invoices/${inv.replaces_invoice_id}`}>{inv.replaces_number}</Link></p>}
        </Card>
      )}
      <div className="no-print mb-4 grid gap-3 sm:grid-cols-4">
        <Card bodyClass="p-3"><div className="text-xs text-muted">التكلفة</div><Money v={inv.cost_total} cur strong /></Card>
        <Card bodyClass="p-3"><div className="text-xs text-muted">مجمل الربح</div><Money v={profit} cur strong signed /></Card>
        <Card bodyClass="p-3"><div className="text-xs text-muted">العميل</div><Link className="font-medium text-brand-fg hover:underline" href={`/customers/${inv.customer_id}`}>{inv.customer_name}</Link></Card>
        <Card bodyClass="p-3">
          {inv.source === 'manual'
            ? <><div className="text-xs text-muted">أصدرها</div><span>{inv.created_by_name ?? '—'} <span className="text-muted">(يدوياً)</span></span></>
            : <><div className="text-xs text-muted">الموقع عند الإصدار</div>
              {inv.distance_m != null ? <span><span className="num">{fmtDecimal(inv.distance_m, 0)}</span> م من العميل {inv.outside_geofence && <Badge tone="warn">خارج النطاق</Badge>}</span> : <span className="text-muted">غير متوفر</span>}</>}
        </Card>
      </div>
      {inv.einvoice_error && inv.einvoice_status === 'failed' && <ErrorBox message={`الفوترة الوطنية: ${inv.einvoice_error}`} />}
      <InvoiceDocument inv={inv} />
      {cancel && <CancelModal inv={inv} onClose={() => setCancel(false)} onDone={() => { setCancel(false); reload(); }} />}
      {xml && <XmlModal id={inv.id} onClose={() => setXml(false)} />}
    </>
  );
}
