'use client';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, ErrorBox, Field, Loading, Money, PageHeader, Qty } from '@/components/ui';
import { errMsg, patch, post, put } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { usePriceLists, useSettings, useTaxCategories } from '@/lib/data';
import { fmtDecimal, fmtMoney, fmtQty } from '@/lib/format';
import { linkPrices, priceParts } from '@/lib/pack';
import { useApi } from '@/lib/hooks';
import { can } from '@/lib/roles';

export default function ProductDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const toast = useToast();
  const { data: p, error, loading, setData } = useApi<any>(`/products/${id}`);
  const tax = useTaxCategories();
  const lists = usePriceLists();
  const incl = !!useSettings().data?.prices_include_tax;
  const canEdit = can(user?.role, 'productsEdit');
  const canPrice = can(user?.role, 'pricesEdit');
  const [f, setF] = useState<any>(null);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [unit, setUnit] = useState({ name: '', factor: '' });
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!p) return;
    setF({ name: p.name, barcode: p.barcode ?? '', sapCode: p.sap_code ?? '', category: p.category ?? '', taxCategoryId: p.tax_category_id, isActive: p.is_active });
    setPrices(Object.fromEntries(p.prices.map((x: any) => [`${x.price_list_id}|${x.unit_id}`, x.price])));
  }, [p]);

  async function run(key: string, fn: () => Promise<any>, ok: string) {
    setBusy(key);
    try { setData(await fn()); toast.success(ok); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(null); }
  }

  if (error) return <ErrorBox message={error} />;
  if (loading || !p || !f) return <Loading />;
  const rate = tax.data?.find((t) => t.id === f.taxCategoryId)?.rate ?? '0';
  const original = Object.fromEntries(p.prices.map((x: any) => [`${x.price_list_id}|${x.unit_id}`, x.price]));
  const changed = Object.entries(prices).filter(([k, v]) => v !== '' && v !== original[k]);

  return (
    <>
      <PageHeader back="/products" title={p.name} subtitle={<><span className="num">{p.sku}</span> · متوسط التكلفة <Money v={p.avg_cost ?? 0} cur /> لكل {p.base_unit} · الكمية المقيّمة <Qty v={p.valued_qty ?? 0} unit={p.base_unit} /></>}
        actions={<>{p.track_batches && <Badge tone="info">تتبّع الدفعات</Badge>}{!p.is_active && <Badge>موقوف</Badge>}</>} />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="البيانات الأساسية" bodyClass="grid gap-4 p-4 sm:grid-cols-2">
          <Field label="اسم الصنف"><input className="input" disabled={!canEdit} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="الباركود"><input className="input" dir="ltr" disabled={!canEdit} value={f.barcode} onChange={(e) => setF({ ...f, barcode: e.target.value })} /></Field>
          <Field label="رمز SAP"><input className="input" dir="ltr" disabled={!canEdit} value={f.sapCode} onChange={(e) => setF({ ...f, sapCode: e.target.value })} /></Field>
          <Field label="الفئة"><input className="input" disabled={!canEdit} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} /></Field>
          <Field label="الفئة الضريبية" hint="تغيير الضريبة يؤثر على الفواتير الجديدة فقط">
            <select className="input" disabled={!canEdit} value={f.taxCategoryId} onChange={(e) => setF({ ...f, taxCategoryId: e.target.value })}>
              {tax.data?.map((t) => <option key={t.id} value={t.id}>{t.name} ({fmtDecimal(t.rate, 3, { trim: true })}%)</option>)}
            </select>
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="checkbox" disabled={!canEdit} checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} /> صنف فعّال
          </label>
          {canEdit && (
            <div className="sm:col-span-2">
              <Button loading={busy === 'basic'} icon="check" onClick={() => run('basic', () => patch(`/products/${id}`, { ...f, barcode: f.barcode || null, sapCode: f.sapCode.trim() || null, category: f.category || null }), 'تم حفظ الصنف')}>حفظ</Button>
            </div>
          )}
        </Card>

        <Card title="الوحدات" bodyClass="p-0">
          <table className="tbl">
            <thead><tr><th>الوحدة</th><th className="n">المعامل</th><th>الباركود</th></tr></thead>
            <tbody>
              {p.units.map((u: any) => (
                <tr key={u.id}><td className="font-medium">{u.name} {u.is_base && <Badge tone="brand">أساسية</Badge>}</td><td className="n"><span className="num">{fmtQty(u.factor)}</span> {p.base_unit}</td><td className="num text-muted">{u.barcode ?? '—'}</td></tr>
              ))}
            </tbody>
          </table>
          {canEdit && (
            <div className="flex flex-wrap items-end gap-2 border-t border-line p-4">
              <Field label="وحدة جديدة" className="flex-1"><input className="input" value={unit.name} onChange={(e) => setUnit({ ...unit, name: e.target.value })} placeholder="شدّة" /></Field>
              <Field label={`عدد ${p.base_unit}`} className="w-32"><input className="input" dir="ltr" inputMode="decimal" value={unit.factor} onChange={(e) => setUnit({ ...unit, factor: e.target.value })} /></Field>
              <Button variant="secondary" icon="plus" loading={busy === 'unit'} disabled={!unit.name || !unit.factor}
                onClick={() => run('unit', async () => { const r = await post(`/products/${id}/units`, unit); setUnit({ name: '', factor: '' }); return r; }, 'تمت إضافة الوحدة')}>إضافة</Button>
            </div>
          )}
        </Card>

        <Card title="الأسعار" subtitle={canPrice ? 'اكتب سعر الحبة أو الكرتونة والثاني بينحسب لحاله. الأسعار تسري على الفواتير الجديدة' : 'تعديل الأسعار لمدير المبيعات'} className="xl:col-span-2" bodyClass="overflow-x-auto p-0">
          <table className="tbl">
            <thead><tr><th>قائمة الأسعار</th>{p.units.map((u: any) => <th key={u.id} className="n">{u.name}</th>)}</tr></thead>
            <tbody>
              {lists.data?.map((l) => (
                <tr key={l.id}>
                  <td className="font-medium">{l.name}{l.is_default && <span className="ms-1 text-xs text-muted">(افتراضية)</span>}</td>
                  {p.units.map((u: any) => {
                    const k = `${l.id}|${u.id}`;
                    return (
                      <td key={u.id} className="n">
                        {canPrice ? (
                          <input className={`input w-28 ${prices[k] !== original[k] && prices[k] ? 'border-accent' : ''}`} dir="ltr" inputMode="decimal" placeholder="—"
                            aria-label={`سعر ${u.name} — ${l.name}`} value={prices[k] ?? ''} onChange={(e) => setPrices(linkPrices(prices, p.units.map((x: any) => ({ key: `${l.id}|${x.id}`, factor: x.factor, isBase: x.is_base })), k, e.target.value))} />
                        ) : original[k] ? <Money v={original[k]} /> : <span className="text-faint">—</span>}
                        {prices[k] && <div className="mt-1 text-xs text-muted">مع الضريبة <span className="num font-semibold text-fg">{fmtMoney(priceParts(prices[k], rate, incl).total)}</span></div>}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {canPrice && (
            <div className="flex items-center gap-3 border-t border-line p-4">
              <Button icon="check" disabled={!changed.length} loading={busy === 'prices'}
                onClick={() => run('prices', () => put(`/products/${id}/prices`, changed.map(([k, price]) => { const [priceListId, unitId] = k.split('|'); return { priceListId, unitId, price }; })), 'تم تحديث الأسعار')}>
                حفظ الأسعار
              </Button>
              {changed.length > 0 && <span className="text-xs text-accent">{changed.length} سعر معدّل</span>}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
