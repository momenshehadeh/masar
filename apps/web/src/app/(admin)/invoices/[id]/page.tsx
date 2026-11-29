'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { InvoiceDocument } from '@/components/invoice-doc';
import { Badge, Button, Card, ErrorBox, Loading, Money, PageHeader } from '@/components/ui';
import { fmtDecimal } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { milliToStr, toMilli } from '@/lib/money';

export default function InvoicePage() {
  const { id } = useParams<{ id: string }>();
  const { data: inv, error, loading } = useApi<any>(`/invoices/${id}`);
  if (error) return <ErrorBox message={error} />;
  if (loading || !inv) return <Loading rows={8} />;
  const profit = milliToStr(toMilli(inv.net_total) - toMilli(inv.cost_total));
  return (
    <>
      <PageHeader back="/invoices" title={<>فاتورة <span className="num">{inv.number}</span></>} subtitle={inv.customer_name}
        actions={<Button icon="print" onClick={() => window.print()}>طباعة</Button>} />
      <div className="no-print mb-4 grid gap-3 sm:grid-cols-4">
        <Card bodyClass="p-3"><div className="text-xs text-muted">التكلفة</div><Money v={inv.cost_total} cur strong /></Card>
        <Card bodyClass="p-3"><div className="text-xs text-muted">مجمل الربح</div><Money v={profit} cur strong signed /></Card>
        <Card bodyClass="p-3"><div className="text-xs text-muted">العميل</div><Link className="font-medium text-brand-fg hover:underline" href={`/customers/${inv.customer_id}`}>{inv.customer_name}</Link></Card>
        <Card bodyClass="p-3"><div className="text-xs text-muted">الموقع عند الإصدار</div>
          {inv.distance_m != null ? <span><span className="num">{fmtDecimal(inv.distance_m, 0)}</span> م من العميل {inv.outside_geofence && <Badge tone="warn">خارج النطاق</Badge>}</span> : <span className="text-muted">غير متوفر</span>}
        </Card>
      </div>
      <InvoiceDocument inv={inv} />
    </>
  );
}
