'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useToast } from '@/components/toast';
import { Button, Card, ErrorBox, Field, PageHeader } from '@/components/ui';
import { errMsg, post } from '@/lib/api';
import { usePriceLists, useSettings, useTaxCategories } from '@/lib/data';
import { fmtDecimal, fmtMoney } from '@/lib/format';
import { linkPrices, PackUnit, priceParts } from '@/lib/pack';

export default function NewProductPage() {
  const router = useRouter();
  const toast = useToast();
  const tax = useTaxCategories();
  const lists = usePriceLists();
  const incl = !!useSettings().data?.prices_include_tax;
  const [f, setF] = useState({ sku: '', sapCode: '', barcode: '', name: '', category: '', baseUnit: 'حبة', taxCategoryId: '', trackBatches: false });
  const [units, setUnits] = useState<Array<{ name: string; factor: string }>>([{ name: 'كرتونة', factor: '24' }]);
  const [prices, setPrices] = useState<Record<string, string>>({}); // `${listId}|${unitName}` → price
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!f.taxCategoryId && tax.data?.length) setF((x) => ({ ...x, taxCategoryId: tax.data![0].id }));
  }, [tax.data, f.taxCategoryId]);

  const allUnits = [f.baseUnit, ...units.filter((u) => u.name.trim() && u.name !== f.baseUnit).map((u) => u.name)];
  const rate = tax.data?.find((t) => t.id === f.taxCategoryId)?.rate ?? '0';
  /** سعر الحبة ↔ سعر الكرتونة بينحسبوا من بعض */
  const packUnits = (listId: string, us = units): PackUnit[] => [
    { key: `${listId}|${f.baseUnit}`, factor: '1', isBase: true },
    ...us.filter((u) => u.name.trim() && u.name !== f.baseUnit).map((u) => ({ key: `${listId}|${u.name}`, factor: u.factor || '0', isBase: false })),
  ];
  function setFactor(i: number, factor: string) {
    const nu = units.map((x, j) => (j === i ? { ...x, factor } : x));
    setUnits(nu);
    // تغيّر عدد الحبات: نعيد حساب سعر الكرتونة من سعر الحبة
    setPrices((p) => {
      let next = p;
      for (const l of lists.data ?? []) {
        const bk = `${l.id}|${f.baseUnit}`;
        if (p[bk]) next = linkPrices({ ...next, [`${l.id}|${units[i].name}`]: '' }, packUnits(l.id, nu), bk, p[bk]);
      }
      return next;
    });
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const body = {
        ...f, barcode: f.barcode || null, sapCode: f.sapCode.trim() || null, category: f.category || null,
        units: units.filter((u) => u.name.trim()).map((u) => ({ name: u.name.trim(), factor: u.factor })),
        prices: Object.entries(prices).filter(([, v]) => v !== '').map(([k, price]) => {
          const [priceListId, unitName] = k.split('|');
          return { priceListId, unitName, price };
        }).filter((p) => allUnits.includes(p.unitName)),
      };
      const r = await post('/products', body);
      toast.success('تم إنشاء الصنف');
      router.push(`/products/${r.id}`);
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="صنف جديد" back="/products" />
      <form onSubmit={submit} className="space-y-5">
        {error && <ErrorBox message={error} />}
        <Card title="البيانات الأساسية" bodyClass="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="رمز الصنف (SKU)" required><input className="input" dir="ltr" value={f.sku} onChange={set('sku')} required /></Field>
          <Field label="اسم الصنف" required><input className="input" value={f.name} onChange={set('name')} required /></Field>
          <Field label="الباركود"><input className="input" dir="ltr" value={f.barcode} onChange={set('barcode')} /></Field>
          <Field label="رمز SAP" hint="رمز الصنف بنظام SAP الخاص بالشركة (اختياري)"><input className="input" dir="ltr" value={f.sapCode} onChange={set('sapCode')} /></Field>
          <Field label="الفئة"><input className="input" value={f.category} onChange={set('category')} placeholder="سناكات، مشروبات…" /></Field>
          <Field label="الوحدة الأساسية" required hint="أصغر وحدة بيع — تُحسب بها الكميات والتكلفة"><input className="input" value={f.baseUnit} onChange={set('baseUnit')} required /></Field>
          <Field label="الفئة الضريبية" required>
            <select className="input" value={f.taxCategoryId} onChange={set('taxCategoryId')} required>
              {tax.data?.map((t) => <option key={t.id} value={t.id}>{t.name} ({fmtDecimal(t.rate, 3, { trim: true })}%)</option>)}
            </select>
          </Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" className="checkbox" checked={f.trackBatches} onChange={(e) => setF({ ...f, trackBatches: e.target.checked })} />
            تتبّع الدفعات وتواريخ الانتهاء (يُطلب رقم الدفعة والانتهاء عند الاستلام)
          </label>
        </Card>

        <Card title="وحدات إضافية" subtitle="مثال: كرتونة = 24 حبة"
          actions={<Button type="button" size="sm" variant="secondary" icon="plus" onClick={() => setUnits([...units, { name: '', factor: '' }])}>وحدة</Button>}
          bodyClass="space-y-2 p-4">
          {units.length === 0 && <div className="text-sm text-muted">الصنف يُباع بالوحدة الأساسية فقط.</div>}
          {units.map((u, i) => (
            <div key={i} className="flex items-end gap-2">
              <Field label="اسم الوحدة" className="flex-1"><input className="input" value={u.name} onChange={(e) => setUnits(units.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} /></Field>
              <Field label={`عدد ${f.baseUnit || 'الوحدات'}`} className="w-36"><input className="input" dir="ltr" inputMode="decimal" value={u.factor} onChange={(e) => setFactor(i, e.target.value)} /></Field>
              <Button type="button" variant="ghost" icon="trash" aria-label="حذف" onClick={() => setUnits(units.filter((_, j) => j !== i))} />
            </div>
          ))}
        </Card>

        <Card title="الأسعار" subtitle="سعر البيع لكل وحدة في كل قائمة أسعار بالدينار. اكتب سعر الحبة أو سعر الكرتونة، والثاني بينحسب لحاله." bodyClass="overflow-x-auto p-0">
          <table className="tbl">
            <thead><tr><th>قائمة الأسعار</th>{allUnits.map((u) => <th key={u} className="n">{u}</th>)}</tr></thead>
            <tbody>
              {lists.data?.map((l) => (
                <tr key={l.id}>
                  <td className="font-medium">{l.name}{l.is_default && <span className="ms-1 text-xs text-muted">(افتراضية)</span>}</td>
                  {allUnits.map((u) => (
                    <td key={u} className="n">
                      <input className="input w-28" dir="ltr" inputMode="decimal" placeholder="0.000" aria-label={`سعر ${u} — ${l.name}`}
                        value={prices[`${l.id}|${u}`] ?? ''} onChange={(e) => setPrices(linkPrices(prices, packUnits(l.id), `${l.id}|${u}`, e.target.value))} />
                      {prices[`${l.id}|${u}`] && <div className="mt-1 text-xs text-muted">مع الضريبة <span className="num font-semibold text-fg">{fmtMoney(priceParts(prices[`${l.id}|${u}`], rate, incl).total)}</span></div>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <div className="flex gap-2">
          <Button type="submit" loading={busy} icon="check">إنشاء الصنف</Button>
          <Button type="button" variant="secondary" onClick={() => router.back()}>إلغاء</Button>
        </div>
      </form>
    </>
  );
}
