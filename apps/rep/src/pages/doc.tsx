import { Icon } from '@/components/icons';
import { Badge, Button, EmptyState, Money, Num } from '@/components/ui';
import { fmtDate, fmtDateTime, fmtQty } from '@/lib/format';
import { NO_SALE_REASONS, PAY_METHOD, PAYMENT_TYPE, REASON_LABEL, REFUND_METHOD, RETURN_STATUS } from '@/lib/labels';
import { docTitle, DocStatus } from '../components/status';
import { navigate, useRoute } from '../lib/router';
import { isNative, useStore } from '../lib/store';

export function DocPage({ id }: { id: string }) {
  const { docs, bundle, retry, discard, session } = useStore();
  const { query } = useRoute();
  const d = docs.find((x) => x.localId === id);
  if (!d || !bundle) return <EmptyState title="المستند غير موجود على هذا الجهاز" icon="invoice" />;
  const isNew = query.get('new') === '1';
  const number = d.server?.number || d.ref;

  return (
    <div className="space-y-4">
      {isNew ? (
        <div className="no-print pt-2 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-ok text-white"><Icon name="check" size={32} /></div>
          <h1 className="mt-3 text-xl font-bold">تم حفظ {docTitle(d)}</h1>
          <p className="mt-1 text-sm text-muted">{d.status === 'synced' ? 'ووصل للنظام.' : 'محفوظ على الجهاز، ويُرسل للنظام تلقائياً عند توفر الإنترنت.'}</p>
        </div>
      ) : (
        <a href={`#/c/${d.customerId}`} className="no-print inline-flex items-center gap-1 text-sm text-muted"><Icon name="chevronRight" size={16} /> {d.customerName}</a>
      )}

      {d.status === 'rejected' && (
        <div className="no-print space-y-3 rounded-lg border border-bad/30 bg-bad-soft p-4 text-sm">
          <div className="font-semibold text-bad">رفض النظام هذا المستند</div>
          <p>{d.error}</p>
          <p className="text-xs text-muted">لم يُسجَّل في النظام. راجع المشرف، ثم أعد المحاولة (مثلاً بعد تحميل السيارة) أو احذفه من الجهاز.</p>
          <div className="flex gap-2">
            <Button size="sm" icon="refresh" onClick={() => retry(d.localId)}>إعادة المحاولة</Button>
            <Button size="sm" variant="secondary" icon="trash" onClick={async () => {
              if (window.confirm('حذف هذا المستند من الجهاز نهائياً؟ لن يُرسل للنظام.')) { await discard(d.localId); navigate('/activity', { replace: true }); }
            }}>حذف من الجهاز</Button>
          </div>
        </div>
      )}

      <article className="receipt card p-4">
        <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
          <div>
            <div className="text-xs text-muted">{docTitle(d)}{d.type === 'invoice' && d.view.paymentType && ` · ${PAYMENT_TYPE[d.view.paymentType]}`}</div>
            <div className="num text-lg font-bold">{number}</div>
            {!d.server?.number && <div className="text-[0.7rem] text-muted">رقم مؤقت — يصدر الرقم الرسمي عند الإرسال</div>}
            <div className="text-xs text-muted"><Num>{fmtDateTime(d.createdAt)}</Num></div>
          </div>
          <span className="no-print"><DocStatus d={d} /></span>
        </div>
        <div className="grid grid-cols-2 gap-3 border-b border-line py-3 text-sm">
          <div><div className="text-xs text-muted">البائع</div><div className="font-medium">{bundle.company.name}</div>{bundle.company.tax_number && <div className="text-xs text-muted">ضريبي <Num>{bundle.company.tax_number}</Num></div>}</div>
          <div><div className="text-xs text-muted">العميل</div><div className="font-medium">{d.customerName}</div><div className="text-xs text-muted">المندوب {session?.user.full_name}</div></div>
        </div>

        {d.view.lines && (
          <ul className="divide-y divide-line">
            {d.view.lines.map((l, i) => (
              <li key={i} className="flex items-start justify-between gap-2 py-2.5 text-sm">
                <div className="min-w-0">
                  <div className="font-medium">{l.name}{l.isBonus && <Badge tone="accent" className="ms-1.5">بونص</Badge>}</div>
                  {l.isBonus ? <div className="text-xs text-muted"><Num>{fmtQty(l.qty)}</Num> {l.unitName} مجاناً{l.promoName && ` · ${l.promoName}`}</div> : (
                  <div className="text-xs text-muted"><Num>{fmtQty(l.qty)}</Num> {l.unitName} × <Money v={l.price} />{Number(l.discountPct) > 0 && <> · خصم <Num>{l.discountPct}%</Num></>}{l.promoName && ` (${l.promoName})`}{l.reasonCode && ` · ${REASON_LABEL[l.reasonCode] ?? l.reasonCode}`}</div>)}
                </div>
                <Money v={l.total} strong />
              </li>
            ))}
          </ul>
        )}

        {d.type === 'invoice' && (
          <dl className="space-y-1 border-t border-line pt-3 text-sm">
            <div className="flex justify-between"><dt className="text-muted">الإجمالي</dt><dd><Money v={d.view.gross} /></dd></div>
            {Number(d.view.discount) > 0 && <div className="flex justify-between"><dt className="text-muted">الخصم</dt><dd><Money v={d.view.discount} /></dd></div>}
            <div className="flex justify-between"><dt className="text-muted">الصافي</dt><dd><Money v={d.view.net} /></dd></div>
            <div className="flex justify-between"><dt className="text-muted">الضريبة</dt><dd><Money v={d.view.tax} /></dd></div>
            <div className="flex justify-between pt-1 text-lg font-bold"><dt>المجموع</dt><dd><Money v={d.server?.total ?? d.view.total} cur /></dd></div>
          </dl>
        )}
        {d.type === 'payment' && (
          <div className="py-3 text-center">
            <div className="text-3xl font-bold"><Money v={d.view.amount} cur /></div>
            <div className="text-sm text-muted">{PAY_METHOD[d.view.method ?? 'cash']}</div>
          </div>
        )}
        {d.type === 'return' && (
          <div className="space-y-1 border-t border-line pt-3 text-sm">
            <div className="flex justify-between"><span className="text-muted">القيمة التقديرية</span><Money v={d.view.total} strong /></div>
            <div className="flex justify-between"><span className="text-muted">الاسترداد</span><span>{REFUND_METHOD[d.view.refundMethod ?? 'credit']}</span></div>
            <div className="flex justify-between"><span className="text-muted">الحالة</span>
              <Badge tone={d.server?.status === 'approved' ? 'ok' : 'warn'}>{d.server?.status ? RETURN_STATUS[d.server.status] : 'بانتظار الإرسال ثم الاعتماد'}</Badge></div>
            <p className="pt-1 text-xs text-muted">لا تُرجع البضاعة للسيارة ولا تدفع للعميل قبل اعتماد المشرف.</p>
          </div>
        )}
        {d.type === 'order' && (
          <div className="space-y-1 border-t border-line pt-3 text-sm">
            <div className="flex justify-between"><span className="text-muted">موعد التسليم</span><Num>{fmtDate(d.view.deliveryDate)}</Num></div>
            <div className="flex justify-between"><span className="text-muted">القيمة التقديرية</span><Money v={d.view.total} strong /></div>
            <p className="pt-1 text-xs text-muted">ما بتنقص من السيارة. لما تسلّم البضاعة، افتح العميل واضغط «تحويل لفاتورة».</p>
          </div>
        )}
        {d.type === 'visit' && (
          <div className="py-3 text-sm">زيارة بدون بيع — السبب: <b>{NO_SALE_REASONS.find(([k]) => k === d.view.reason)?.[1] ?? d.view.reason}</b></div>
        )}
        {d.view.signature && (
          <div className="mt-3 border-t border-line pt-3">
            <div className="mb-1 text-xs text-muted">توقيع العميل</div>
            <img src={d.view.signature} alt="توقيع العميل" className="h-24 rounded border border-line bg-white" />
          </div>
        )}
      </article>

      <div className="no-print flex flex-col gap-2">
        {d.type !== 'visit' && !isNative() && <Button size="lg" variant="secondary" icon="print" onClick={() => window.print()}>طباعة</Button>}
        <Button size="lg" onClick={() => navigate(`/c/${d.customerId}`)}>العودة للعميل</Button>
        <Button size="lg" variant="secondary" onClick={() => navigate('/')}>خط السير</Button>
      </div>
    </div>
  );
}
