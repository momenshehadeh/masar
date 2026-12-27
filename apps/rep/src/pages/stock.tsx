import { useMemo, useState } from 'react';
import { EmptyState, Num, SearchInput } from '@/components/ui';
import { fmtQty } from '@/lib/format';
import { matches } from '@/components/col-filter';
import { toMilli } from '@/lib/money';
import { cartonText } from '@/lib/pack';
import { useStore } from '../lib/store';

export function StockPage() {
  const { view, bundle } = useStore();
  const [q, setQ] = useState('');
  const items = useMemo(() => {
    return (view?.products ?? []).filter((p) => toMilli(p.van_qty) !== 0n && (!q.trim() || matches(`${p.name} ${p.sku} ${p.sap_code ?? ''} ${p.barcode ?? ''} ${(p.units ?? []).map((u) => u.barcode ?? '').join(' ')}`, q)));
  }, [view, q]);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">مخزون السيارة<span className="block text-sm font-normal text-muted">{bundle?.van?.name}</span></h1>
      <SearchInput value={q} onChange={setQ} placeholder="ابحث باسم الصنف أو الرمز أو الباركود" />
      {items.length === 0 ? <EmptyState title="السيارة فارغة" hint="يُحمّل أمين المستودع البضاعة على سيارتك من النظام" icon="truck" /> : (
        <ul className="card divide-y divide-line">
          {items.map((p) => {
            const big = [...(p.units ?? [])].filter((u) => !u.isBase).sort((a, b) => Number(b.factor) - Number(a.factor))[0];
            return (
              <li key={p.id} className="flex items-center justify-between gap-3 p-3.5 text-sm">
                <div className="min-w-0"><div className="truncate font-medium">{p.name}</div><div className="text-xs text-muted"><Num>{p.sku}</Num>{p.barcode && <> · باركود <Num>{p.barcode}</Num></>}</div></div>
                <div className="text-left">
                  <div className="font-semibold"><Num>{fmtQty(p.van_qty)}</Num> {p.base_unit}</div>
                  {big && <div className="text-xs text-muted">{cartonText(p.van_qty, big.factor, big.name, p.base_unit)}</div>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-center text-xs text-muted">الكميات تشمل فواتيرك التي لم تُرسل بعد.</p>
    </div>
  );
}
