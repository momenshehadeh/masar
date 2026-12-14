import { useEffect, useMemo, useState } from 'react';
import { Icon } from '@/components/icons';
import { Badge, Card, EmptyState, Money, Num } from '@/components/ui';
import { fmtDate, fmtInt, todayISO } from '@/lib/format';
import { getPosition, mapsUrl, type Pos } from '@/lib/geo';
import { DAYS, VISIT_OUTCOME } from '@/lib/labels';
import { nearestRoute } from '../lib/places';
import { useStore } from '../lib/store';
import { isCreditRep } from '../lib/types';

export function TodayPage() {
  const { view, bundle, rejected } = useStore();
  const [pos, setPos] = useState<Pos | null | undefined>(undefined);
  useEffect(() => { getPosition(8000).then(setPos); }, []);
  const dow = new Date().getDay();
  const planned = useMemo(() => (view?.customers ?? []).filter((c) => c.visit_days?.includes(dow)), [view, dow]);
  const route = useMemo(() => (pos ? nearestRoute(planned, pos.lat, pos.lng) : planned), [planned, pos]);
  if (!view || !bundle) return null;
  const done = route.filter((c) => c.visits_today?.length).length;

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-xl font-bold">خط سير اليوم</h1>
          <div className="text-sm text-muted">{DAYS[dow]} <Num>{fmtDate(todayISO())}</Num></div>
        </div>
        <button onClick={() => { setPos(undefined); getPosition(8000).then(setPos); }} className="flex h-10 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-sm">
          <Icon name="refresh" size={16} /> الموقع
        </button>
      </div>

      {rejected > 0 && (
        <a href="#/activity" className="flex items-start gap-2 rounded-lg border border-bad/30 bg-bad-soft p-3 text-sm text-bad">
          <Icon name="alert" className="mt-0.5" /> <span><Num>{rejected}</Num> مستند رفضه النظام عند الإرسال — افتح «نشاطي» لمعرفة السبب.</span>
        </a>
      )}
      {pos === null && (
        <div className="flex items-start gap-2 rounded-lg border border-warn/30 bg-warn-soft p-3 text-sm">
          <Icon name="alert" className="mt-0.5 text-warn" />
          <span>الموقع غير متاح — فعّل خدمة الموقع ليُرتَّب المسار من مكانك. الموقع يعمل بدون إنترنت.</span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        {isCreditRep(bundle) ? (
        <a href="#/orders" className="card col-span-2 flex items-center gap-3 p-4">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-soft text-brand-fg"><Icon name="invoice" size={22} /></span>
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">طلبياتي قيد التنفيذ: <Num>{view.openOrders.length}</Num></div>
            {view.openOrders.some((o) => o.status === 'pending_approval') && <div className="text-xs text-accent"><Num>{view.openOrders.filter((o) => o.status === 'pending_approval').length}</Num> بانتظار موافقة المدير</div>}
          </div>
          <span className="text-sm text-brand-fg">عرض ←</span>
        </a>
        ) : (
        <a href="#/stock" className="card col-span-2 flex items-center gap-3 p-4">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-soft text-brand-fg"><Icon name="truck" size={22} /></span>
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{bundle.van?.name ?? 'لا توجد سيارة مخصصة'}</div>
            {bundle.van?.vehicle_plate && <div className="text-xs text-muted">لوحة <Num>{bundle.van.vehicle_plate}</Num></div>}
          </div>
          <span className="text-sm text-brand-fg">المخزون ←</span>
        </a>
        )}
        <div className="card p-4">
          <div className="text-xs text-muted">النقد معك</div>
          <div className="mt-1 text-lg font-bold"><Money v={view.cashOnHand} cur /></div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-muted">مبيعات اليوم</div>
          <div className="mt-1 text-lg font-bold"><Money v={view.today.total} cur /></div>
          <div className="text-xs text-muted"><Num>{fmtInt(view.today.invoices)}</Num> فاتورة</div>
        </div>
      </div>

      <div className="flex items-center justify-between pt-1">
        <h2 className="font-semibold">الزيارات <span className="text-sm font-normal text-muted">(<Num>{done}</Num> من <Num>{route.length}</Num>)</span></h2>
        {pos && <span className="text-xs text-ok">● مرتّب حسب موقعك</span>}
      </div>
      {route.length > 0 && (
        <div className="h-2 overflow-hidden rounded-full bg-surface-3"><div className="h-full rounded-full bg-ok transition-all" style={{ width: `${(done / route.length) * 100}%` }} /></div>
      )}

      {route.length === 0 ? (
        <Card><EmptyState title="لا توجد زيارات مخططة اليوم" hint="يمكنك زيارة أي عميل من قائمة عملائك" icon="route" /></Card>
      ) : (
        <ol className="space-y-2.5">
          {route.map((c, i) => {
            const visited = !!c.visits_today?.length;
            return (
              <li key={c.id} className={`card overflow-hidden ${visited ? 'opacity-75' : ''}`}>
                <a href={`#/c/${c.id}`} className="flex items-start gap-3 p-3.5 active:bg-surface-2">
                  <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold ${visited ? 'bg-ok text-white' : 'bg-brand-soft text-brand-fg'}`}>
                    {visited ? <Icon name="check" size={18} /> : <Num>{i + 1}</Num>}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{c.name}</div>
                    <div className="truncate text-xs text-muted">{[c.region_name, c.address].filter(Boolean).join(' · ') || '—'}</div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {[...new Set(c.visits_today ?? [])].map((o) => <Badge key={o} tone="ok">{VISIT_OUTCOME[o]}</Badge>)}
                      {Number(c.balance) !== 0 && <Badge tone={Number(c.balance) > 0 ? 'accent' : 'info'}>رصيد <Money v={c.balance} /></Badge>}
                    </div>
                  </div>
                  <Icon name="chevronLeft" className="mt-2 text-faint" />
                </a>
                <div className="flex border-t border-line text-sm">
                  {c.lat && c.lng ? (
                    <a href={mapsUrl(c.lat, c.lng)} target="_blank" rel="noopener" className="flex h-11 flex-1 items-center justify-center gap-1.5 text-brand-fg active:bg-surface-2">
                      <Icon name="map" size={16} /> الاتجاهات
                    </a>
                  ) : <span className="flex h-11 flex-1 items-center justify-center text-xs text-faint">بدون موقع</span>}
                  {c.phone && (
                    <a href={`tel:${c.phone}`} className="flex h-11 flex-1 items-center justify-center gap-1.5 border-s border-line text-brand-fg active:bg-surface-2">
                      <Icon name="phone" size={16} /> اتصال
                    </a>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <a href="#/customers" className="card flex items-center justify-between p-4 text-sm">
        <span><Icon name="users" className="me-2 inline text-muted" size={16} />كل عملائي{view.customers.length > route.length && <> (+<Num>{view.customers.length - route.length}</Num> خارج خط اليوم)</>}</span>
        <Icon name="chevronLeft" className="text-faint" />
      </a>
    </div>
  );
}
