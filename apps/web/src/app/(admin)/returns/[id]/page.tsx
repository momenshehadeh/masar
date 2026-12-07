'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Badge, Card, ErrorBox, Loading, Money, PageHeader, Qty } from '@/components/ui';
import { EInvoiceBadge } from '@/components/invoice-doc';
import { fileUrl } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { REASON_LABEL, REFUND_METHOD, RETURN_KIND } from '@/lib/labels';
import { can } from '@/lib/roles';
import { DecideButtons } from '../decide';

function Status({ s }: { s: string }) {
  return s === 'pending' ? <Badge tone="warn" dot>بانتظار الاعتماد</Badge> : s === 'approved' ? <Badge tone="ok" dot>معتمد</Badge> : <Badge tone="bad" dot>مرفوض</Badge>;
}

export default function ReturnPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { data: r, error, loading, setData } = useApi<any>(`/returns/${id}`);
  const [zoom, setZoom] = useState<string | null>(null);
  if (error) return <ErrorBox message={error} />;
  if (loading || !r) return <Loading rows={6} />;
  return (
    <>
      <PageHeader back="/returns" title={<>{RETURN_KIND[r.kind]} <span className="num">{r.number}</span></>}
        subtitle={<>{r.customer_name} · <span className="num">{fmtDateTime(r.created_at)}</span> · {r.rep_name}</>}
        actions={<>{<Status s={r.status} />}{r.status === 'pending' && can(user?.role, 'returnsDecide') && <DecideButtons ret={r} onDone={setData} />}</>} />
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-4">
          <Card bodyClass="p-3"><div className="text-xs text-muted">القيمة (شامل الضريبة)</div><Money v={r.total} cur strong /><div className="text-xs text-muted">الصافي <Money v={r.net_total} /> · الضريبة <Money v={r.tax_total} /></div></Card>
          <Card bodyClass="p-3"><div className="text-xs text-muted">التكلفة</div><Money v={r.cost_total} cur strong /></Card>
          <Card bodyClass="p-3"><div className="text-xs text-muted">طريقة الاسترداد</div><div className="font-medium">{REFUND_METHOD[r.refund_method]}</div></Card>
          <Card bodyClass="p-3"><div className="text-xs text-muted">الفاتورة الأصلية</div>
            {r.original_invoice_id ? (can(user?.role, 'salesView') ? <Link href={`/invoices/${r.original_invoice_id}`} className="num font-medium text-brand-fg hover:underline">{r.original_invoice_number}</Link> : <span className="num font-medium">{r.original_invoice_number}</span>) : <span className="text-muted">بدون</span>}
          </Card>
        </div>
        {(r.reason || r.notes || r.status !== 'pending') && (
          <Card bodyClass="grid gap-4 p-4 text-sm sm:grid-cols-3">
            {r.reason && <div><div className="text-xs text-muted">السبب</div>{r.reason}</div>}
            {r.notes && <div><div className="text-xs text-muted">ملاحظات المندوب</div>{r.notes}</div>}
            {r.status !== 'pending' && (
              <div>
                <div className="text-xs text-muted">القرار</div>
                <div>{r.decided_by_name ?? 'النظام (اعتماد تلقائي)'} · <span className="num">{fmtDateTime(r.decided_at)}</span></div>
                {r.decision_note && <div className="mt-1 text-muted">{r.decision_note}</div>}
                {r.credit_note_number && <div className="mt-1">إشعار دائن <span className="num font-semibold">{r.credit_note_number}</span> <EInvoiceBadge status={r.einvoice_status} /></div>}
              </div>
            )}
          </Card>
        )}
        <Card title="الأسطر" bodyClass="p-0 overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>#</th><th>الصنف</th><th>السبب</th><th className="n">الكمية</th><th className="n">السعر</th><th className="n">الصافي</th><th className="n">الضريبة</th><th className="n">المجموع</th><th>الصورة</th></tr></thead>
            <tbody>
              {r.lines.map((l: any) => (
                <tr key={l.line_no}>
                  <td><span className="num text-muted">{l.line_no}</span></td>
                  <td className="font-medium">{l.product_name}{l.batch_no && <div className="text-xs text-muted">دفعة <span className="num">{l.batch_no}</span></div>}</td>
                  <td><Badge tone={r.kind === 'damage' ? 'bad' : 'neutral'}>{REASON_LABEL[l.reason_code] ?? l.reason_code}</Badge></td>
                  <td className="n"><Qty v={l.qty} unit={l.unit_name} /></td>
                  <td className="n"><Money v={l.unit_price} /></td>
                  <td className="n"><Money v={l.net} /></td>
                  <td className="n"><Money v={l.tax_amount} /></td>
                  <td className="n font-medium"><Money v={l.total} /></td>
                  <td>{l.photo_url ? (
                    <button onClick={() => setZoom(fileUrl(l.photo_url))} className="block overflow-hidden rounded-md border border-line">
                      <img src={fileUrl(l.photo_url)} alt={`صورة ${l.product_name}`} className="h-14 w-14 object-cover" />
                    </button>
                  ) : <span className="text-faint">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        {r.lines.some((l: any) => l.photo_url) && (
          <Card title="صور التوالف" bodyClass="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
            {r.lines.filter((l: any) => l.photo_url).map((l: any) => (
              <figure key={l.line_no} className="overflow-hidden rounded-lg border border-line">
                <button className="block w-full" onClick={() => setZoom(fileUrl(l.photo_url))}><img src={fileUrl(l.photo_url)} alt={l.product_name} className="aspect-square w-full object-cover" /></button>
                <figcaption className="p-2 text-xs">{l.product_name} — {REASON_LABEL[l.reason_code]}</figcaption>
              </figure>
            ))}
          </Card>
        )}
      </div>
      {zoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={() => setZoom(null)}>
          <img src={zoom} alt="صورة مكبرة" className="max-h-full max-w-full rounded-lg" />
        </div>
      )}
    </>
  );
}
