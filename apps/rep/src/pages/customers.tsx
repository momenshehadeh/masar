import { useMemo, useState } from 'react';
import { Icon } from '@/components/icons';
import { Badge, EmptyState, Money, Num, SearchInput } from '@/components/ui';
import { DAYS } from '@/lib/labels';
import { useStore } from '../lib/store';

export function CustomersPage() {
  const { view } = useStore();
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (view?.customers ?? []).filter((c) => !t || c.name.toLowerCase().includes(t) || c.code.toLowerCase().includes(t) || (c.phone ?? '').includes(t) || (c.owner_name ?? '').toLowerCase().includes(t));
  }, [view, q]);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">عملائي <span className="text-sm font-normal text-muted">(<Num>{view?.customers.length ?? 0}</Num>)</span></h1>
      <SearchInput value={q} onChange={setQ} placeholder="ابحث بالاسم أو الرمز أو الهاتف" />
      {list.length === 0 ? <EmptyState title="لا يوجد عملاء" icon="users" /> : (
        <ul className="card divide-y divide-line">
          {list.map((c) => (
            <li key={c.id}>
              <a href={`#/c/${c.id}`} className="flex items-center gap-3 p-3.5 active:bg-surface-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{c.name}</div>
                  <div className="truncate text-xs text-muted"><Num>{c.code}</Num>{c.region_name && ` · ${c.region_name}`}{c.visit_days?.length ? ` · ${c.visit_days.map((d) => DAYS[d]).join('، ')}` : ''}</div>
                </div>
                {Number(c.balance) !== 0 && <Badge tone={Number(c.balance) > 0 ? 'accent' : 'info'}><Money v={c.balance} /></Badge>}
                <Icon name="chevronLeft" className="text-faint" />
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
