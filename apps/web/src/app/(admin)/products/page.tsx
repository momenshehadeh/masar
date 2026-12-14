'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge, Card, EmptyState, ErrorBox, LinkButton, Loading, Money, PageHeader, Qty, SearchInput, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Product, usePriceLists } from '@/lib/data';
import { fmtQty } from '@/lib/format';
import { useApi, useDebounced } from '@/lib/hooks';
import { can } from '@/lib/roles';

export default function ProductsPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [active, setActive] = useState('true');
  const s = useDebounced(search);
  const { data, error, loading, reload } = useApi<Product[]>(`/products${qs({ search: s, active })}`);
  const lists = usePriceLists();
  const def = lists.data?.find((l) => l.is_default) ?? lists.data?.[0];

  return (
    <>
      <PageHeader title="الأصناف" subtitle={data ? `${data.length} صنف` : undefined}
        actions={can(user?.role, 'productsEdit') && <LinkButton href="/products/new" variant="primary" icon="plus">صنف جديد</LinkButton>} />
      <Card className="mb-4" bodyClass="grid gap-3 p-3 sm:grid-cols-[1fr_12rem]">
        <SearchInput value={search} onChange={setSearch} placeholder="الاسم أو الرمز أو رمز SAP أو الباركود" />
        <select className="input" value={active} onChange={(e) => setActive(e.target.value)} aria-label="الحالة">
          <option value="true">الفعّالة</option><option value="false">الموقوفة</option><option value="">الكل</option>
        </select>
      </Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? <Card><EmptyState title="لا توجد أصناف" icon="tag" /></Card> : (
        <TableWrap tall>
          <table className="tbl">
            <thead>
              <tr><th>الرمز</th><th>الصنف</th><th>الفئة</th><th>الوحدات</th><th>الضريبة</th><th className="n">سعر الوحدة الأساسية{def ? ` (${def.name})` : ''}</th><th className="n">متوسط التكلفة</th><th className="n">الرصيد</th><th></th></tr>
            </thead>
            <tbody>
              {data.map((p) => {
                const base = p.units?.find((u) => u.isBase);
                const price = p.prices?.find((x) => x.priceListId === def?.id && x.unitId === base?.id)?.price;
                return (
                  <tr key={p.id} className="clickable" onClick={() => router.push(`/products/${p.id}`)}>
                    <td className="text-muted"><span className="num">{p.sku}</span>{p.sap_code && <div className="num text-xs text-faint">SAP {p.sap_code}</div>}</td>
                    <td><div className="font-medium">{p.name}</div>{p.barcode && <div className="num text-xs text-faint">{p.barcode}</div>}</td>
                    <td className="text-muted">{p.category ?? '—'}</td>
                    <td className="text-xs">
                      {p.units?.map((u) => (
                        <span key={u.id} className="me-1 inline-block rounded bg-surface-3 px-1.5 py-0.5">{u.name}{!u.isBase && <> × <span className="num">{fmtQty(u.factor)}</span></>}</span>
                      ))}
                    </td>
                    <td className="text-xs text-muted">{p.tax_name}</td>
                    <td className="n">{price ? <Money v={price} /> : <span className="text-xs text-warn">بدون سعر</span>}</td>
                    <td className="n text-muted"><Money v={p.avg_cost ?? 0} /></td>
                    <td className="n"><Qty v={p.stock_qty} unit={p.base_unit} /></td>
                    <td className="whitespace-nowrap">
                      {p.track_batches && <Badge tone="info">دفعات</Badge>} {!p.is_active && <Badge>موقوف</Badge>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      ))}
    </>
  );
}
