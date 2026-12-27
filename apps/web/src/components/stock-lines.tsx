'use client';
import { useMemo } from 'react';
import { Product } from '@/lib/data';
import { fmtMoney, fmtQty } from '@/lib/format';
import { milliToStr, toMilli } from '@/lib/money';
import { cartonText, divFactor, mulFactor } from '@/lib/pack';
import { Combobox } from './combobox';
import { Button, Field } from './ui';

export interface StockLine {
  key: string; productId: string; unitId: string; qty: string;
  unitCost?: string; batchNo?: string; expiryDate?: string; productionDate?: string;
}

let k = 1;
/** وحدة الكرتونة: المسمّاة كرتونة وإلا أكبر وحدة */
export const cartonOf = (p: Product | undefined) => {
  const us = (p?.units ?? []).filter((u) => !u.isBase && Number(u.factor) > 1);
  return us.find((u) => u.name.includes('كرتون')) ?? us.sort((a, b) => Number(b.factor) - Number(a.factor))[0];
};

/** حاسبة السطر: مجموع الحبات والكراتين، وسعر الحبة والكرتونة، والمجموع */
export function LineCalc({ p, unitId, qty, price, tax }: { p: Product; unitId: string; qty: string; price?: string; tax?: string }) {
  const u = p.units?.find((x) => x.id === unitId);
  if (!u || !toMilli(qty)) return null;
  const c = cartonOf(p);
  const base = mulFactor(qty, u.factor);
  const Item = ({ label, children }: { label: string; children: React.ReactNode }) => <span className="whitespace-nowrap text-muted">{label} <b className="font-semibold text-fg">{children}</b></span>;
  return (
    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 rounded-md bg-brand-soft/60 px-3 py-1.5 text-xs">
      <Item label="مجموع الحبات"><span className="num">{fmtQty(base)}</span> {p.base_unit}</Item>
      {c && <Item label="بالكرتون">{cartonText(base, c.factor, c.name, p.base_unit)}</Item>}
      {price && toMilli(price) > 0n && <>
        <Item label={`سعر ${p.base_unit}`}><span className="num">{u.isBase ? fmtMoney(price) : fmtMoney(divFactor(price, u.factor))}</span></Item>
        {c && <Item label={`سعر ${c.name}`}><span className="num">{u.id === c.id ? fmtMoney(price) : fmtMoney(milliToStr(toMilli(mulFactor(price, c.factor)) * 1000n / toMilli(u.factor)))}</span></Item>}
        <Item label="المجموع"><span className="num">{fmtMoney(mulFactor(price, qty))}</span></Item>
        {tax !== undefined && <Item label="مع الضريبة"><span className="num">{fmtMoney(tax)}</span></Item>}
      </>}
    </div>
  );
}

export const newLine = (): StockLine => ({ key: String(k++), productId: '', unitId: '', qty: '' });

/** أسطر مستند مخزون: صنف + وحدة + كمية (+ تكلفة ودفعة للاستلام) */
export function StockLinesEditor({ lines, setLines, products, mode, available }:
  { lines: StockLine[]; setLines: (l: StockLine[]) => void; products: Product[]; mode: 'receipt' | 'purchase_return' | 'transfer' | 'adjustment'; available?: Record<string, string> }) {
  const items = useMemo(() => products.map((p) => ({
    id: p.id, label: p.name, sub: `${p.sku}${available ? ` · المتوفر ${fmtQty(available[p.id] ?? 0)} ${p.base_unit}` : ''}`,
    search: [p.sap_code, p.barcode, ...(p.units ?? []).map((u) => u.barcode)].filter(Boolean).join(' '),
  })), [products, available]);
  const upd = (i: number, patch: Partial<StockLine>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  return (
    <div className="space-y-3">
      {lines.map((l, i) => {
        const p = products.find((x) => x.id === l.productId);
        const batches = mode === 'receipt' && p?.track_batches;
        return (
          <div key={l.key} className="rounded-lg border border-line bg-surface-2 p-3">
            <div className="grid gap-3 sm:grid-cols-12">
              <Field label="الصنف" className="sm:col-span-5">
                <Combobox items={items} value={l.productId} ariaLabel="الصنف" required
                  onChange={(id) => { const np = products.find((x) => x.id === id); upd(i, { productId: id, unitId: np?.units?.find((u) => u.isBase)?.id ?? '' }); }} />
              </Field>
              <Field label="الوحدة" className="sm:col-span-3">
                <select className="input" value={l.unitId} onChange={(e) => upd(i, { unitId: e.target.value })} disabled={!p}>
                  {p?.units?.map((u) => <option key={u.id} value={u.id}>{u.name}{!u.isBase ? ` (${fmtQty(u.factor)} ${p.base_unit})` : ''}</option>)}
                </select>
              </Field>
              <Field label={mode === 'adjustment' ? 'الفرق (+ زيادة / − نقص)' : 'الكمية'} className="sm:col-span-2">
                <input className="input" dir="ltr" inputMode="decimal" value={l.qty} required onChange={(e) => upd(i, { qty: e.target.value })} placeholder={mode === 'adjustment' ? '-2' : '0'} />
              </Field>
              {(mode === 'receipt' || mode === 'purchase_return') && (
                <Field label={mode === 'receipt' ? 'تكلفة الوحدة' : 'سعر الإرجاع'} className="sm:col-span-2">
                  <input className="input" dir="ltr" inputMode="decimal" value={l.unitCost ?? ''} required={mode === 'receipt'} onChange={(e) => upd(i, { unitCost: e.target.value })} placeholder="0.000" />
                </Field>
              )}
              {mode === 'receipt' && p && (
                <Field label="تاريخ الإنتاج" className="sm:col-span-4"><input className="input" type="date" value={l.productionDate ?? ''} onChange={(e) => upd(i, { productionDate: e.target.value })} /></Field>
              )}
              {batches && (
                <>
                  <Field label="رقم الدفعة" required className="sm:col-span-4"><input className="input" dir="ltr" value={l.batchNo ?? ''} required onChange={(e) => upd(i, { batchNo: e.target.value })} /></Field>
                  <Field label="تاريخ الانتهاء" required className="sm:col-span-4"><input className="input" type="date" value={l.expiryDate ?? ''} required onChange={(e) => upd(i, { expiryDate: e.target.value })} /></Field>
                </>
              )}
            </div>
            {p && mode !== 'adjustment' && <LineCalc p={p} unitId={l.unitId} qty={l.qty} price={l.unitCost} />}
            <div className="mt-2 flex justify-end">
              <Button type="button" size="sm" variant="ghost" icon="trash" onClick={() => setLines(lines.filter((_, j) => j !== i))} disabled={lines.length === 1}>حذف السطر</Button>
            </div>
          </div>
        );
      })}
      <Button type="button" variant="secondary" icon="plus" onClick={() => setLines([...lines, newLine()])}>إضافة صنف</Button>
    </div>
  );
}
