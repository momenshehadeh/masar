import { useState } from 'react';
import { Icon } from '@/components/icons';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, EmptyState, Modal, Money, Num } from '@/components/ui';
import { fmtDate, fmtDateTime, fmtQty } from '@/lib/format';
import { mapsUrl } from '@/lib/geo';
import { NO_SALE_REASONS, PAYMENT_TYPE } from '@/lib/labels';
import { milliToStr, toMilli } from '@/lib/money';
import { docTitle, DocStatus, OrderStatus } from '../components/status';
import { isCreditRep } from '../lib/types';
import { locate } from '../lib/locate';
import { useStore } from '../lib/store';

function Action({ href, icon, label, tone, onClick }: { href?: string; icon: string; label: string; tone: string; onClick?: () => void }) {
  const cls = `card flex h-24 flex-col items-center justify-center gap-2 text-sm font-semibold active:scale-[0.98] transition ${tone}`;
  const inner = <><Icon name={icon} size={26} />{label}</>;
  return href ? <a href={href} className={cls}>{inner}</a> : <button type="button" onClick={onClick} className={cls}>{inner}</button>;
}

export function CustomerPage({ id }: { id: string }) {
  const { view, bundle, docs, addDoc } = useStore();
  const toast = useToast();
  const [noSale, setNoSale] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const c = view?.byCustomer.get(id);
  if (!c || !bundle) return <EmptyState title="العميل غير موجود في بيانات الجهاز" hint="قد يكون نُقل لمندوب آخر — حدّث البيانات عند توفر الإنترنت" icon="users" />;

  const credit = isCreditRep(bundle);
  const limit = toMilli(c.credit_limit);
  const available = limit > 0n ? milliToStr(limit - toMilli(c.balance) > 0n ? limit - toMilli(c.balance) : 0n) : null;
  const mine = docs.filter((d) => d.customerId === id);
  const orders = view!.openOrders.filter((o) => o.customerId === id);
  const localIds = new Set(docs.map((d) => d.localId));
  const serverInv = bundle.recent.invoices.filter((i) => i.customer_id === id && !localIds.has(i.client_uuid)).slice(0, 5);

  async function submitNoSale() {
    setBusy(true);
    const loc = await locate(bundle!, c!);
    await addDoc({
      type: 'visit', customerId: c!.id, customerName: c!.name,
      payload: { customerId: c!.id, reason, lat: loc.pos?.lat ?? null, lng: loc.pos?.lng ?? null },
      view: { reason },
    });
    toast.success('تم تسجيل الزيارة بدون بيع');
    setBusy(false);
    setNoSale(false);
  }

  return (
    <div className="space-y-4">
      <a href="#/" className="inline-flex items-center gap-1 text-sm text-muted"><Icon name="chevronRight" size={16} /> خط السير</a>
      <div className="card p-4">
        <h1 className="text-xl font-bold">{c.name}</h1>
        <div className="text-sm text-muted"><Num>{c.code}</Num>{c.owner_name && ` · ${c.owner_name}`}</div>
        {c.address && <div className="mt-1 text-sm text-muted">{c.address}</div>}
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-lg bg-surface-2 p-3">
            <div className="text-xs text-muted">الرصيد المستحق</div>
            <div className="mt-0.5 text-lg font-bold"><Money v={c.balance} cur signed /></div>
          </div>
          <div className="rounded-lg bg-surface-2 p-3">
            <div className="text-xs text-muted">{available ? 'المتاح من الائتمان' : 'الائتمان'}</div>
            <div className="mt-0.5 text-lg font-bold">{available ? <Money v={available} cur /> : <span className="text-base">نقدي فقط</span>}</div>
            {available && <div className="text-[0.7rem] text-muted">الحد <Money v={c.credit_limit} /> · <Num>{c.payment_terms_days}</Num> يوم</div>}
          </div>
        </div>
        <div className="mt-3 flex gap-2">
          {c.phone && <a href={`tel:${c.phone}`} className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-line-strong text-sm"><Icon name="phone" size={16} /> <Num>{c.phone}</Num></a>}
          {c.lat && c.lng && <a href={mapsUrl(c.lat, c.lng)} target="_blank" rel="noopener" className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-line-strong text-sm"><Icon name="map" size={16} /> الخريطة</a>}
        </div>
      </div>

      {credit ? (
      <div className="grid grid-cols-2 gap-3">
        <Action href={`#/c/${id}/order`} icon="invoice" label="طلبية جديدة (آجل)" tone="!bg-brand !text-white !border-transparent col-span-2 !h-20 !flex-row" />
        <Action href={`#/c/${id}/payment`} icon="cash" label="تحصيل" tone="text-ok" />
        <Action onClick={() => { setReason(''); setNoSale(true); }} icon="ban" label="لا يوجد طلب" tone="text-muted" />
      </div>
      ) : (
      <div className="grid grid-cols-2 gap-3">
        <Action href={`#/c/${id}/invoice`} icon="invoice" label="فاتورة جديدة" tone="!bg-brand !text-white !border-transparent col-span-2 !h-20 !flex-row" />
        <Action href={`#/c/${id}/return?kind=return`} icon="return" label="مرتجع" tone="text-info" />
        <Action href={`#/c/${id}/return?kind=damage`} icon="alert" label="تالف" tone="text-bad" />
        <Action href={`#/c/${id}/payment`} icon="cash" label="تحصيل" tone="text-ok" />
        <Action href={`#/c/${id}/order`} icon="list" label="طلبية مسبقة" tone="text-brand-fg" />
        <Action onClick={() => { setReason(''); setNoSale(true); }} icon="ban" label="لا يوجد بيع" tone="text-muted col-span-2 !h-14 !flex-row" />
      </div>
      )}

      {orders.length > 0 && (
        <Card title={credit ? 'طلبيات قيد التنفيذ' : 'طلبيات مفتوحة'} bodyClass="p-0">
          <ul className="divide-y divide-line">
            {orders.map((o) => (
              <li key={o.key} className="flex items-center justify-between gap-2 p-3 text-sm">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 font-medium">طلبية <span className="num">{o.number}</span> {credit && <OrderStatus o={o} />}</div>
                  <div className="text-xs text-muted">تسليم <Num>{fmtDate(o.deliveryDate)}</Num> · {o.lines.map((l) => `${bundle.products.find((p) => p.id === l.productId)?.name ?? ''} ${fmtQty(l.qty)}`).join('، ')}</div>
                </div>
                {credit ? <Money v={o.estTotal} strong /> : <a href={`#/c/${id}/invoice?order=${o.key}`} className="shrink-0 rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white">تحويل لفاتورة</a>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="آخر الحركات" bodyClass="p-0">
        {mine.length === 0 && serverInv.length === 0 ? <div className="p-4 text-sm text-muted">لا توجد حركات حديثة لهذا العميل.</div> : (
          <ul className="divide-y divide-line">
            {mine.map((d) => (
              <li key={d.localId}>
                <a href={`#/doc/${d.localId}`} className="flex items-center justify-between gap-2 p-3 text-sm active:bg-surface-2">
                  <div>
                    <div className="font-medium">{docTitle(d)} <span className="num text-muted">{d.server?.number || d.ref}</span></div>
                    <div className="text-xs text-muted"><Num>{fmtDateTime(d.createdAt)}</Num></div>
                  </div>
                  <div className="flex flex-col items-end gap-1">{(d.view.total || d.view.amount) && <Money v={d.view.total ?? d.view.amount} strong />}<DocStatus d={d} /></div>
                </a>
              </li>
            ))}
            {serverInv.map((i) => (
              <li key={i.id} className="flex items-center justify-between p-3 text-sm">
                <div><div className="num font-medium">{i.number}</div><div className="text-xs text-muted"><Num>{fmtDateTime(i.issued_at)}</Num></div></div>
                <div className="text-left"><Money v={i.total} strong /><div><Badge tone={i.payment_type === 'cash' ? 'brand' : 'accent'}>{PAYMENT_TYPE[i.payment_type]}</Badge></div></div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Modal open={noSale} onClose={() => setNoSale(false)} title="زيارة بدون بيع"
        footer={<><Button variant="secondary" onClick={() => setNoSale(false)}>إلغاء</Button><Button loading={busy} disabled={!reason} onClick={submitNoSale}>تسجيل</Button></>}>
        <div className="space-y-2">
          <p className="mb-2 text-sm text-muted">اختر سبب عدم البيع</p>
          {NO_SALE_REASONS.map(([k, l]) => (
            <label key={k} className={`flex h-12 cursor-pointer items-center gap-3 rounded-lg border px-3 ${reason === k ? 'border-brand-fg bg-brand-soft' : 'border-line-strong'}`}>
              <input type="radio" name="reason" className="checkbox" checked={reason === k} onChange={() => setReason(k)} />{l}
            </label>
          ))}
        </div>
      </Modal>
    </div>
  );
}
