'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '@/components/icons';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, ErrorBox, Loading, Modal, Money, Num } from '@/components/ui';
import { errMsg, post, qs } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { getPosition, mapsUrl, uuid } from '@/lib/geo';
import { useApi } from '@/lib/hooks';
import { NO_SALE_REASONS, PAYMENT_TYPE } from '@/lib/labels';
import { milliToStr, toMilli } from '@/lib/money';

function Action({ href, icon, label, tone, onClick }: { href?: string; icon: string; label: string; tone: string; onClick?: () => void }) {
  const cls = `card flex h-24 flex-col items-center justify-center gap-2 text-sm font-semibold active:scale-[0.98] transition ${tone}`;
  const inner = <><Icon name={icon} size={26} />{label}</>;
  return href ? <Link href={href} className={cls}>{inner}</Link> : <button type="button" onClick={onClick} className={cls}>{inner}</button>;
}

export default function RepCustomerPage() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const { data: c, error, loading } = useApi<any>(`/customers/${id}`);
  const inv = useApi<any[]>(`/invoices${qs({ customerId: id, limit: 5 })}`);
  const [noSale, setNoSale] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [visitKey] = useState(uuid);

  async function submitNoSale() {
    setBusy(true);
    const pos = await getPosition();
    try {
      await post('/rep/visits', { clientUuid: visitKey, customerId: id, reason, lat: pos?.lat ?? null, lng: pos?.lng ?? null });
      toast.success('تم تسجيل الزيارة بدون بيع');
      setNoSale(false);
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }

  if (error) return <ErrorBox message={error} />;
  if (loading || !c) return <Loading rows={5} />;
  const limit = toMilli(c.credit_limit);
  const available = limit > 0n ? milliToStr(limit - toMilli(c.balance) > 0n ? limit - toMilli(c.balance) : 0n) : null;

  return (
    <div className="space-y-4">
      <Link href="/rep" className="inline-flex items-center gap-1 text-sm text-muted"><Icon name="chevronRight" size={16} /> خط السير</Link>
      <div className="card p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-bold">{c.name}</h1>
            <div className="text-sm text-muted"><Num>{c.code}</Num>{c.owner_name && ` · ${c.owner_name}`}</div>
            {c.address && <div className="mt-1 text-sm text-muted">{c.address}</div>}
          </div>
          {!c.is_active && <Badge tone="bad">موقوف</Badge>}
        </div>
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
          {c.lat && <a href={mapsUrl(c.lat, c.lng)} target="_blank" rel="noopener" className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-lg border border-line-strong text-sm"><Icon name="map" size={16} /> خرائط Google</a>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Action href={`/rep/customer/${id}/invoice`} icon="invoice" label="فاتورة جديدة" tone="!bg-brand !text-white !border-transparent col-span-2 !h-20 !flex-row" />
        <Action href={`/rep/customer/${id}/return?kind=return`} icon="return" label="مرتجع" tone="text-info" />
        <Action href={`/rep/customer/${id}/return?kind=damage`} icon="alert" label="تالف" tone="text-bad" />
        <Action href={`/rep/customer/${id}/payment`} icon="cash" label="تحصيل" tone="text-ok" />
        <Action onClick={() => { setReason(''); setNoSale(true); }} icon="ban" label="لا يوجد بيع" tone="text-muted" />
      </div>

      <Card title="آخر الفواتير" bodyClass="p-0">
        {inv.loading && !inv.data ? <div className="p-4"><Loading rows={2} /></div> : inv.data?.length ? (
          <ul className="divide-y divide-line">
            {inv.data.map((i) => (
              <li key={i.id}>
                <Link href={`/rep/invoice/${i.id}`} className="flex items-center justify-between p-3 text-sm active:bg-surface-2">
                  <div><div className="num font-medium">{i.number}</div><div className="text-xs text-muted"><Num>{fmtDateTime(i.issued_at)}</Num></div></div>
                  <div className="text-left"><Money v={i.total} strong /><div><Badge tone={i.payment_type === 'cash' ? 'brand' : 'accent'}>{PAYMENT_TYPE[i.payment_type]}</Badge></div></div>
                </Link>
              </li>
            ))}
          </ul>
        ) : <div className="p-4 text-sm text-muted">لا توجد فواتير سابقة لك لهذا العميل.</div>}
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
