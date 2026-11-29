'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Icon } from '@/components/icons';
import { Card, EmptyState, ErrorBox, Loading, Money, Num, SearchInput } from '@/components/ui';
import { qs } from '@/lib/api';
import { useApi, useDebounced } from '@/lib/hooks';
import { DAYS } from '@/lib/labels';

export default function RepCustomersPage() {
  const [search, setSearch] = useState('');
  const s = useDebounced(search);
  const { data, error, loading, reload } = useApi<any[]>(`/customers${qs({ search: s })}`);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">عملائي</h1>
      <SearchInput value={search} onChange={setSearch} placeholder="اسم المحل أو الرمز أو الهاتف" />
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? <Card><EmptyState title="لا يوجد عملاء" icon="users" /></Card> : (
        <ul className="space-y-2">
          {data.filter((c) => c.is_active).map((c) => (
            <li key={c.id}>
              <Link href={`/rep/customer/${c.id}`} className="card flex items-center gap-3 p-3.5 active:bg-surface-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{c.name}</div>
                  <div className="truncate text-xs text-muted"><Num>{c.code}</Num>{c.region_name && ` · ${c.region_name}`}{c.visit_days?.length ? ` · ${c.visit_days.length === 7 ? 'يومياً' : c.visit_days.map((d: number) => DAYS[d]).join('، ')}` : ''}</div>
                </div>
                <div className="text-left text-sm"><Money v={c.balance} signed /><div className="text-[0.7rem] text-muted">الرصيد</div></div>
                <Icon name="chevronLeft" className="text-faint" />
              </Link>
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}
