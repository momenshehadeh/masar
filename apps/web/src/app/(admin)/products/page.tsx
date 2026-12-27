'use client';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { matches, ResultCount, useColFilters } from '@/components/col-filter';
import { cartonOf } from '@/components/stock-lines';
import { Badge, Card, EmptyState, ErrorBox, LinkButton, Loading, Money, PageHeader, Qty, SearchInput, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Product, usePriceLists, useSettings } from '@/lib/data';
import { fmtQty } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { cartonText, mulFactor, priceParts } from '@/lib/pack';
import { can } from '@/lib/roles';

const barcodes = (p: Product) => [...new Set([p.barcode, ...(p.units ?? []).map((u) => u.barcode)].filter(Boolean))] as string[];

export default function ProductsPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [active, setActive] = useState('true');
  const { data, error, loading, reload } = useApi<Product[]>(`/products${qs({ active })}`);
  const incl = !!useSettings().data?.prices_include_tax;
  const lists = usePriceLists();
  const def = lists.data?.find((l) => l.is_default) ?? lists.data?.[0];
  const showBarcode = can(user?.role, 'barcodeView');

  const rows = useMemo(() => (data ?? []).map((p) => {
    const base = p.units?.find((u) => u.isBase);
    const carton = cartonOf(p);
    const priceOf = (unitId?: string) => p.prices?.find((x) => x.priceListId === def?.id && x.unitId === unitId)?.price;
    const price = priceOf(base?.id);
    const cartonPrice = carton && (priceOf(carton.id) ?? (price && mulFactor(price, carton.factor)));
    return {
      p, carton, codes: barcodes(p),
      piece: price ? priceParts(price, p.tax_rate, incl) : null,
      box: cartonPrice ? priceParts(cartonPrice, p.tax_rate, incl) : null,
    };
  }), [data, def?.id, incl]);
  const found = useMemo(() => (search.trim() ? rows.filter(({ p, codes }) => matches(`${p.name} ${p.sku} ${p.sap_code ?? ''} ${codes.join(' ')}`, search)) : rows), [rows, search]);
  const flt = useColFilters(found, {
    sku: (r) => `${r.p.sku} ${r.p.sap_code ?? ''}`, name: (r) => r.p.name, category: (r) => r.p.category, units: (r) => r.p.units?.map((u) => `${u.name} ${fmtQty(u.factor)}`).join(' '),
    price: (r) => r.piece?.net, tax: (r) => r.p.tax_name, total: (r) => r.piece?.total, box: (r) => r.box?.total, stock: (r) => fmtQty(r.p.stock_qty), barcode: (r) => r.codes.join(' '),
  });

  return (
    <>
      <PageHeader title="الأصناف" subtitle={def ? `الأسعار من قائمة «${def.name}»` : undefined}
        actions={can(user?.role, 'productsEdit') && <LinkButton href="/products/new" variant="primary" icon="plus">صنف جديد</LinkButton>} />
      <Card className="mb-4" bodyClass="grid gap-3 p-3 sm:grid-cols-[1fr_12rem]">
        <SearchInput value={search} onChange={setSearch} placeholder="الاسم أو الرمز أو رمز SAP أو الباركود" />
        <select className="input" value={active} onChange={(e) => setActive(e.target.value)} aria-label="الحالة">
          <option value="true">الفعّالة</option><option value="false">الموقوفة</option><option value="">الكل</option>
        </select>
      </Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? <Card><EmptyState title="لا توجد أصناف" icon="tag" /></Card> : (
        <>
          <ResultCount shown={flt.rows.length} total={rows.length} active={flt.active || !!search} clear={() => { flt.clear(); setSearch(''); }} />
          <TableWrap tall>
            <table className="tbl">
              <thead>
                <tr>
                  {flt.th('sku', 'الرمز')}{flt.th('name', 'الصنف')}{flt.th('category', 'الفئة', { select: true })}{flt.th('units', 'الوحدات')}
                  {flt.th('price', 'السعر قبل الضريبة', { n: true })}{flt.th('tax', 'الضريبة', { n: true, select: true })}{flt.th('total', 'السعر مع الضريبة', { n: true })}
                  {flt.th('box', 'الكرتونة مع الضريبة', { n: true })}{flt.th('stock', 'الرصيد', { n: true })}{showBarcode && flt.th('barcode', 'الباركود')}
                </tr>
              </thead>
              <tbody>
                {flt.rows.map(({ p, carton, piece, box, codes }) => (
                  <tr key={p.id} className="clickable" onClick={() => router.push(`/products/${p.id}`)}>
                    <td className="text-muted"><span className="num">{p.sku}</span>{p.sap_code && <div className="num text-xs text-faint">SAP {p.sap_code}</div>}</td>
                    <td className="min-w-[11rem]"><div className="font-medium">{p.name}</div>{(p.track_batches || !p.is_active) && <div className="mt-0.5 flex gap-1">{p.track_batches && <Badge tone="info">دفعات</Badge>}{!p.is_active && <Badge>موقوف</Badge>}</div>}</td>
                    <td className="text-muted">{p.category ?? '—'}</td>
                    <td className="text-xs">
                      {p.units?.map((u) => (
                        <span key={u.id} className="me-1 inline-block rounded bg-surface-3 px-1.5 py-0.5">{u.name}{!u.isBase && <> × <span className="num">{fmtQty(u.factor)}</span></>}</span>
                      ))}
                    </td>
                    <td className="n">{piece ? <Money v={piece.net} /> : <span className="text-xs text-warn">بدون سعر</span>}</td>
                    <td className="n text-muted">{piece ? <Money v={piece.tax} /> : '—'}<div className="text-xs">{fmtQty(p.tax_rate)}%</div></td>
                    <td className="n">{piece ? <Money v={piece.total} strong /> : '—'}</td>
                    <td className="n">{box ? <Money v={box.total} strong /> : '—'}</td>
                    <td className="n"><Qty v={p.stock_qty} unit={p.base_unit} />{carton && Number(p.stock_qty) > 0 && <div className="text-xs text-muted">{cartonText(p.stock_qty, carton.factor, carton.name, p.base_unit)}</div>}</td>
                    {showBarcode && <td>{codes.length ? codes.map((c) => <div key={c}><span className="num">{c}</span></div>) : <span className="text-faint">—</span>}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </>
      ))}
    </>
  );
}
