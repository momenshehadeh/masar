'use client';
import { QRCodeSVG } from 'qrcode.react';
import { fmtDate, fmtDateTime, fmtDecimal, fmtJOD, fmtQty } from '@/lib/format';
import { EINV_STATUS, PAYMENT_TYPE } from '@/lib/labels';
import { Badge, cx, Money } from './ui';

export function EInvoiceBadge({ status }: { status: string | null }) {
  if (!status) return null;
  const tone = status === 'accepted' ? 'ok' : status === 'failed' ? 'bad' : status === 'skipped' ? 'neutral' : 'warn';
  return <Badge tone={tone} dot>{EINV_STATUS[status] ?? status}</Badge>;
}

/** تخطيط الفاتورة الضريبية — صالح للشاشة والطباعة (A4) */
export function InvoiceDocument({ inv, compact }: { inv: any; compact?: boolean }) {
  const s = inv.seller ?? {};
  const hasDiscount = inv.lines.some((l: any) => Number(l.discount_amount) > 0);
  const signature = typeof inv.signature_data === 'string' && inv.signature_data.startsWith('data:image') ? inv.signature_data : null;
  return (
    <article className="card mx-auto max-w-4xl overflow-hidden print:max-w-none print:border-0">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-brand p-5 sm:p-6">
        <div className="min-w-0">
          <div className="text-xl font-bold text-brand-fg">{s.name}</div>
          <div className="mt-1 space-y-0.5 text-xs text-muted">
            {s.tax_number && <div>الرقم الضريبي: <span className="num text-fg">{s.tax_number}</span></div>}
            {s.commercial_reg && <div>السجل التجاري: <span className="num">{s.commercial_reg}</span></div>}
            {s.address && <div>{s.address}</div>}
            {s.phone && <div>هاتف: <span className="num">{s.phone}</span></div>}
          </div>
        </div>
        <div className="text-left">
          <div className="text-lg font-bold">فاتورة ضريبية</div>
          <div className="text-xs text-muted">{inv.payment_type === 'cash' ? 'فاتورة مبيعات نقدية' : 'فاتورة مبيعات آجلة'}</div>
          <div className="mt-2 text-sm"><span className="num font-semibold">{inv.number}</span></div>
          <div className="text-xs text-muted"><span className="num">{fmtDateTime(inv.issued_at)}</span></div>
        </div>
      </header>

      <section className="grid gap-4 border-b border-line p-5 text-sm sm:grid-cols-3 sm:p-6">
        <div>
          <div className="mb-1 text-xs font-semibold text-muted">المشتري</div>
          <div className="font-semibold">{inv.customer_name}</div>
          {inv.customer_tax_number && <div className="text-xs">الرقم الضريبي: <span className="num">{inv.customer_tax_number}</span></div>}
          {inv.customer_address && <div className="text-xs text-muted">{inv.customer_address}</div>}
          {inv.customer_phone && <div className="text-xs text-muted">هاتف: <span className="num">{inv.customer_phone}</span></div>}
        </div>
        <div>
          <div className="mb-1 text-xs font-semibold text-muted">البيع</div>
          <div>طريقة الدفع: <span className="font-medium">{PAYMENT_TYPE[inv.payment_type]}</span></div>
          {inv.payment_type === 'credit' && <div>تاريخ الاستحقاق: <span className="num">{fmtDate(inv.due_date)}</span></div>}
          <div className="text-xs text-muted">المندوب: {inv.rep_name}{inv.vehicle_plate ? <> · <span className="num">{inv.vehicle_plate}</span></> : ''}</div>
        </div>
        <div>
          <div className="mb-1 text-xs font-semibold text-muted">الفوترة الإلكترونية</div>
          <EInvoiceBadge status={inv.einvoice_status} />
          {inv.einvoice_uuid && <div className="mt-1 break-all text-[0.65rem] text-muted num">{inv.einvoice_uuid}</div>}
          {inv.einvoice_error && <div className="no-print mt-1 text-xs text-bad">{inv.einvoice_error}</div>}
        </div>
      </section>

      <div className="overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th>#</th><th>الصنف</th><th className="n">الكمية</th><th className="n">سعر الوحدة</th>
              {hasDiscount && <th className="n">الخصم</th>}
              <th className={cx('n', compact && 'hidden sm:table-cell print:table-cell')}>الصافي</th><th className={cx('n', compact && 'hidden sm:table-cell print:table-cell')}>الضريبة</th><th className="n">المجموع</th>
            </tr>
          </thead>
          <tbody>
            {inv.lines.map((l: any) => (
              <tr key={l.line_no}>
                <td className="text-muted"><span className="num">{l.line_no}</span></td>
                <td className={compact ? 'min-w-[8rem]' : 'min-w-[12rem]'}><div className="font-medium">{l.product_name}{l.is_bonus && <Badge tone="accent" className="ms-1.5">بونص</Badge>}</div></td>
                <td className="n"><span className="num">{fmtQty(l.qty)}</span> <span className="text-xs text-muted">{l.unit_name}</span></td>
                <td className="n"><Money v={l.unit_price} /></td>
                {hasDiscount && <td className="n">{Number(l.discount_amount) > 0 ? <><Money v={l.discount_amount} /> <span className="text-xs text-muted num">({fmtDecimal(l.discount_pct, 2, { trim: true })}%)</span></> : '—'}</td>}
                <td className={cx('n', compact && 'hidden sm:table-cell print:table-cell')}><Money v={l.net} /></td>
                <td className={cx('n', compact && 'hidden sm:table-cell print:table-cell')}><Money v={l.tax_amount} /> <span className="text-[0.7rem] text-muted num">{fmtDecimal(l.tax_rate, 3, { trim: true })}%</span></td>
                <td className="n font-medium"><Money v={l.total} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="grid gap-6 border-t border-line p-5 sm:grid-cols-[1fr_18rem] sm:p-6">
        <div className="flex flex-wrap items-end gap-6">
          {inv.einvoice_qr ? (
            <div className="text-center">
              <div className="inline-block rounded-lg bg-white p-2"><QRCodeSVG value={inv.einvoice_qr} size={compact ? 104 : 128} level="M" /></div>
              <div className="mt-1 text-[0.65rem] text-muted">رمز الفاتورة الإلكترونية</div>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-line-strong p-3 text-xs text-muted">لم يصدر رمز الفاتورة الإلكترونية بعد</div>
          )}
          {signature && (
            <div className="text-center">
              <div className="rounded-lg border border-line bg-white p-1"><img src={signature} alt="توقيع العميل" className="h-20 w-auto" /></div>
              <div className="mt-1 text-[0.65rem] text-muted">توقيع المستلم</div>
            </div>
          )}
          {inv.notes && <div className="text-sm"><div className="text-xs text-muted">ملاحظات</div>{inv.notes}</div>}
        </div>
        <dl className="space-y-1.5 text-sm">
          <div className="flex justify-between"><dt className="text-muted">الإجمالي</dt><dd><Money v={inv.gross_total} /></dd></div>
          {Number(inv.discount_total) > 0 && <div className="flex justify-between"><dt className="text-muted">الخصم</dt><dd><Money v={inv.discount_total} /></dd></div>}
          <div className="flex justify-between"><dt className="text-muted">الصافي قبل الضريبة</dt><dd><Money v={inv.net_total} /></dd></div>
          <div className="flex justify-between"><dt className="text-muted">ضريبة المبيعات</dt><dd><Money v={inv.tax_total} /></dd></div>
          <div className="flex justify-between border-t border-line-strong pt-2 text-base font-bold"><dt>المجموع المستحق</dt><dd><Money v={inv.total} cur /></dd></div>
          {inv.payment_type === 'credit' && (
            <>
              <div className="flex justify-between text-xs"><dt className="text-muted">المدفوع</dt><dd><Money v={inv.paid} /></dd></div>
              <div className="flex justify-between text-xs"><dt className="text-muted">المتبقي</dt><dd><Money v={inv.outstanding} strong /></dd></div>
            </>
          )}
          <div className="pt-1 text-[0.7rem] text-muted">{inv.prices_include_tax ? 'الأسعار شاملة ضريبة المبيعات' : 'الأسعار غير شاملة ضريبة المبيعات'}</div>
        </dl>
      </section>
      <footer className="border-t border-line bg-surface-2 px-5 py-2 text-center text-[0.7rem] text-muted">
        {s.name} · {fmtJOD(inv.total)} · صادرة عبر رصّتنا
      </footer>
    </article>
  );
}
