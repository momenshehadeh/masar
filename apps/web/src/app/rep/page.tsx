'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/icons';
import { Badge, Card, EmptyState, ErrorBox, Loading, Money, Num } from '@/components/ui';
import { qs } from '@/lib/api';
import { fmtDate, fmtInt, todayISO } from '@/lib/format';
import { getPosition, mapsUrl, Pos } from '@/lib/geo';
import { useApi } from '@/lib/hooks';
import { DAYS, VISIT_OUTCOME } from '@/lib/labels';

export default function RepTodayPage() {
  const [pos, setPos] = useState<Pos | null | undefined>(undefined);
  useEffect(() => { getPosition(8000).then(setPos); }, []);
  // ننتظر الموقع (أو رفضه) قبل الطلب ليُرتّب الخادم المسار من موقعنا
  const { data, error, loading, reload } = useApi<any>(pos === undefined ? null : `/rep/today${qs({ lat: pos?.lat, lng: pos?.lng })}`);
  const done = data?.route.filter((c: any) => c.visited).length ?? 0;
  const dow = new Date(`${todayISO()}T12:00:00Z`).getUTCDay();

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-xl font-bold">خط سير اليوم</h1>
          <div className="text-sm text-muted">{DAYS[dow]} <Num>{fmtDate(todayISO())}</Num></div>
        </div>
        <button onClick={() => { setPos(undefined); getPosition(8000).then(setPos); }} className="flex h-10 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-sm" aria-label="تحديث">
          <Icon name="refresh" size={16} /> تحديث
        </button>
      </div>

      {pos === null && (
        <div className="flex items-start gap-2 rounded-lg border border-warn/30 bg-warn-soft p-3 text-sm text-warn">
          <Icon name="alert" className="mt-0.5" />
          <span className="text-fg">الموقع غير متاح — فعّل خدمة الموقع ليُرتَّب المسار من مكانك. قد ترفض الشركة إصدار الفواتير بدون موقع.</span>
        </div>
      )}
      {error && <ErrorBox message={error} retry={reload} />}
      {(pos === undefined || (loading && !data)) && <Loading rows={4} />}
      {data && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="card col-span-2 flex items-center gap-3 p-4">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-soft text-brand-fg"><Icon name="truck" size={22} /></span>
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold">{data.van?.name ?? 'لا توجد سيارة مخصصة'}</div>
                {data.van?.vehicle_plate && <div className="text-xs text-muted">لوحة <Num>{data.van.vehicle_plate}</Num></div>}
              </div>
              <Link href="/rep/stock" className="text-sm text-brand-fg">المخزون ←</Link>
            </div>
            <div className="card p-4">
              <div className="text-xs text-muted">النقد معك</div>
              <div className="mt-1 text-lg font-bold"><Money v={data.cashOnHand} cur /></div>
            </div>
            <div className="card p-4">
              <div className="text-xs text-muted">مبيعات اليوم</div>
              <div className="mt-1 text-lg font-bold"><Money v={data.sales.total} cur /></div>
              <div className="text-xs text-muted"><Num>{fmtInt(data.sales.invoices)}</Num> فاتورة</div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <h2 className="font-semibold">الزيارات <span className="text-sm font-normal text-muted">(<Num>{done}</Num> من <Num>{data.route.length}</Num>)</span></h2>
            {pos && <span className="text-xs text-ok">● مرتّب حسب موقعك</span>}
          </div>
          {data.route.length > 0 && (
            <div className="h-2 overflow-hidden rounded-full bg-surface-3"><div className="h-full rounded-full bg-ok transition-all" style={{ width: `${(done / data.route.length) * 100}%` }} /></div>
          )}

          {data.route.length === 0 ? (
            <Card><EmptyState title="لا توجد زيارات مخططة اليوم" hint="يمكنك زيارة أي عميل من قائمة عملائك" icon="route" /></Card>
          ) : (
            <ol className="space-y-2.5">
              {data.route.map((c: any) => (
                <li key={c.id} className={`card overflow-hidden ${c.visited ? 'opacity-75' : ''}`}>
                  <Link href={`/rep/customer/${c.id}`} className="flex items-start gap-3 p-3.5 active:bg-surface-2">
                    <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold ${c.visited ? 'bg-ok text-white' : 'bg-brand-soft text-brand-fg'}`}>
                      {c.visited ? <Icon name="check" size={18} /> : <Num>{c.order}</Num>}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2"><span className="truncate font-semibold">{c.name}</span></div>
                      <div className="truncate text-xs text-muted">{[c.region_name, c.address].filter(Boolean).join(' · ') || '—'}</div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {c.visits_today?.map((o: string, i: number) => <Badge key={i} tone="ok">{VISIT_OUTCOME[o]}</Badge>)}
                        {Number(c.balance) !== 0 && <Badge tone={Number(c.balance) > 0 ? 'accent' : 'info'}>رصيد <Money v={c.balance} /></Badge>}
                      </div>
                    </div>
                    <Icon name="chevronLeft" className="mt-2 text-faint" />
                  </Link>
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
              ))}
            </ol>
          )}
          <Link href="/rep/customers" className="card flex items-center justify-between p-4 text-sm">
            <span><Icon name="users" className="me-2 inline text-muted" size={16} />كل عملائي{data.otherCustomers > 0 && <> (+<Num>{data.otherCustomers}</Num> خارج خط اليوم)</>}</span>
            <Icon name="chevronLeft" className="text-faint" />
          </Link>
        </>
      )}
    </div>
  );
}
