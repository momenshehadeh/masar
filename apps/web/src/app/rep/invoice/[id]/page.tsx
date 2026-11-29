'use client';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Icon } from '@/components/icons';
import { InvoiceDocument } from '@/components/invoice-doc';
import { useToast } from '@/components/toast';
import { Button, ErrorBox, Loading, Money } from '@/components/ui';
import { fmtDateTime, fmtJOD, fmtQty } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { PAYMENT_TYPE } from '@/lib/labels';

function View() {
  const { id } = useParams<{ id: string }>();
  const isNew = useSearchParams().get('new') === '1';
  const toast = useToast();
  const { data: inv, error, loading } = useApi<any>(`/invoices/${id}`);
  if (error) return <ErrorBox message={error} />;
  if (loading || !inv) return <Loading rows={6} />;

  const text = [
    `${inv.seller?.name ?? ''} — فاتورة ${inv.number}`,
    `${inv.customer_name} · ${fmtDateTime(inv.issued_at)}`,
    ...inv.lines.map((l: any) => `${l.product_name}: ${fmtQty(l.qty)} ${l.unit_name} = ${l.total}`),
    `المجموع: ${fmtJOD(inv.total)} (${PAYMENT_TYPE[inv.payment_type]})`,
  ].join('\n');

  async function share() {
    try {
      if (navigator.share) await navigator.share({ title: `فاتورة ${inv.number}`, text, url: window.location.href.replace(/\?.*$/, '') });
      else { await navigator.clipboard.writeText(text); toast.success('تم نسخ ملخص الفاتورة'); }
    } catch { /* أُلغيت المشاركة */ }
  }

  return (
    <div className="space-y-4">
      {isNew ? (
        <div className="no-print card border-ok/40 bg-ok-soft p-5 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-ok text-white"><Icon name="check" size={30} /></div>
          <div className="mt-2 text-lg font-bold text-fg">تم إصدار الفاتورة <span className="num">{inv.number}</span></div>
          <div className="mt-1 text-2xl font-bold text-fg"><Money v={inv.total} cur /></div>
          <div className="text-sm text-muted">{PAYMENT_TYPE[inv.payment_type]} · {inv.customer_name}</div>
        </div>
      ) : (
        <Link href={`/rep/customer/${inv.customer_id}`} className="no-print inline-flex items-center gap-1 text-sm text-muted"><Icon name="chevronRight" size={16} /> {inv.customer_name}</Link>
      )}
      <div className="no-print grid grid-cols-2 gap-2">
        <Button size="lg" variant="secondary" icon="share" onClick={share}>مشاركة</Button>
        <Button size="lg" variant="secondary" icon="print" onClick={() => window.print()}>طباعة</Button>
      </div>
      <InvoiceDocument inv={inv} compact />
      <div className="no-print flex flex-col gap-2">
        <Link href={`/rep/customer/${inv.customer_id}`} className="flex h-12 items-center justify-center rounded-lg bg-brand font-medium text-white">العودة للعميل</Link>
        <Link href="/rep" className="flex h-12 items-center justify-center rounded-lg border border-line-strong font-medium">خط السير</Link>
      </div>
    </div>
  );
}

export default function RepInvoiceView() {
  return <Suspense><View /></Suspense>;
}
