'use client';
import { useMemo } from 'react';
import { Product } from '@/lib/data';
import { fmtQty } from '@/lib/format';
import { Combobox } from './combobox';
import { Button, Field } from './ui';

export interface StockLine {
  key: string; productId: string; unitId: string; qty: string;
  unitCost?: string; batchNo?: string; expiryDate?: string;
}

let k = 1;
export const newLine = (): StockLine => ({ key: String(k++), productId: '', unitId: '', qty: '' });

/** أسطر مستند مخزون: صنف + وحدة + كمية (+ تكلفة ودفعة للاستلام) */
export function StockLinesEditor({ lines, setLines, products, mode, available }:
  { lines: StockLine[]; setLines: (l: StockLine[]) => void; products: Product[]; mode: 'receipt' | 'purchase_return' | 'transfer' | 'adjustment'; available?: Record<string, string> }) {
  const items = useMemo(() => products.map((p) => ({
    id: p.id, label: p.name, sub: `${p.sku}${available ? ` · المتوفر ${fmtQty(available[p.id] ?? 0)} ${p.base_unit}` : ''}`,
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
              {batches && (
                <>
                  <Field label="رقم الدفعة" required className="sm:col-span-4"><input className="input" dir="ltr" value={l.batchNo ?? ''} required onChange={(e) => upd(i, { batchNo: e.target.value })} /></Field>
                  <Field label="تاريخ الانتهاء" required className="sm:col-span-4"><input className="input" type="date" value={l.expiryDate ?? ''} required onChange={(e) => upd(i, { expiryDate: e.target.value })} /></Field>
                </>
              )}
            </div>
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
