'use client';
import { useState } from 'react';
import { Badge, Card, EmptyState, ErrorBox, Loading, Money, Num, Qty, SearchInput } from '@/components/ui';
import { fmtDate, fmtQty, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { milliToStr, toMilli } from '@/lib/money';

export default function RepStockPage() {
  const { data, error, loading, reload } = useApi<any[]>('/stock/balances');
  const [search, setSearch] = useState('');
  const rows = (data ?? []).filter((r) => !search || r.product_name.includes(search) || r.sku.toLowerCase().includes(search.toLowerCase()));
  const value = milliToStr((data ?? []).reduce((a, r) => a + toMilli(r.value), 0n));
  const soon = (d: string | null) => d && (new Date(d).getTime() - new Date(todayISO()).getTime()) / 86400000 <= 30;
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">مخزون السيارة</h1>
      <div className="grid grid-cols-2 gap-2">
        <div className="card p-3"><div className="text-xs text-muted">الأصناف</div><div className="text-lg font-bold"><Num>{data?.length ?? 0}</Num></div></div>
        <div className="card p-3"><div className="text-xs text-muted">القيمة بالتكلفة</div><Money v={value} cur strong /></div>
      </div>
      <SearchInput value={search} onChange={setSearch} placeholder="بحث عن صنف" />
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : rows.length === 0 ? <Card><EmptyState title="السيارة فارغة" hint="اطلب من أمين المستودع تحميل السيارة" icon="truck" /></Card> : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.product_id} className="card p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0"><div className="font-medium">{r.product_name}</div><div className="text-xs text-muted"><Num>{r.sku}</Num></div></div>
                <Qty v={r.qty} unit={r.base_unit} className="text-lg font-bold" />
              </div>
              {r.batches?.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {r.batches.map((b: any) => (
                    <Badge key={b.batchId} tone={soon(b.expiryDate) ? 'warn' : 'neutral'}>
                      <Num>{b.batchNo}</Num> · <Num>{fmtQty(b.qty)}</Num> · ينتهي <Num>{fmtDate(b.expiryDate)}</Num>
                    </Badge>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
