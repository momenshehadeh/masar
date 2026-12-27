'use client';
import { useState } from 'react';
import { useSettings, useTaxCategories } from '@/lib/data';
import { fmtDecimal, fmtQty } from '@/lib/format';
import { estimateLine, milliToStr, toMilli } from '@/lib/money';
import { linkPrices, mulFactor, priceParts } from '@/lib/pack';
import { Field, Modal, Money } from './ui';

const num = (v: string) => v.replace(/[^\d.]/g, '');

/** آلة حاسبة الكرتونة: اكتب سعر الحبة أو سعر الكرتونة، والباقي بينحسب لحاله */
export function CartonCalc({ onClose }: { onClose: () => void }) {
  const tax = useTaxCategories();
  const incl = !!useSettings().data?.prices_include_tax;
  const [factor, setFactor] = useState('24');
  const [prices, setPrices] = useState<Record<string, string>>({ piece: '', carton: '' });
  const [cartons, setCartons] = useState('1');
  const [pieces, setPieces] = useState('');
  const [rate, setRate] = useState<string | null>(null);
  const r = rate ?? tax.data?.[0]?.rate ?? '16';
  const units = [{ key: 'piece', factor: '1', isBase: true }, { key: 'carton', factor, isBase: false }];
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setPrices(linkPrices(prices, units, k, num(e.target.value)));
  const total = toMilli(mulFactor(cartons || '0', factor || '0')) + toMilli(pieces);
  const a = estimateLine(cartons || '0', prices.carton || '0', '0', r, incl);
  const b = estimateLine(pieces || '0', prices.piece || '0', '0', r, incl);
  const Row = ({ label, children, strong }: { label: string; children: React.ReactNode; strong?: boolean }) => (
    <div className={`flex items-center justify-between py-1.5 ${strong ? 'text-lg font-bold' : 'text-sm'}`}><span className={strong ? '' : 'text-muted'}>{label}</span><span>{children}</span></div>
  );
  return (
    <Modal open onClose={onClose} title="حاسبة الكرتونة">
      <div className="grid grid-cols-2 gap-3">
        <Field label="كم حبة بالكرتونة"><input className="input" dir="ltr" inputMode="decimal" autoFocus value={factor}
          onChange={(e) => { const f = num(e.target.value); setFactor(f); if (prices.piece) setPrices({ ...prices, carton: fmtDecimal(mulFactor(prices.piece, f), 3, { trim: true, group: false }) }); }} /></Field>
        <Field label="الضريبة">
          <select className="input" value={r} onChange={(e) => setRate(e.target.value)}>
            {tax.data?.map((t) => <option key={t.id} value={t.rate}>{t.name} ({fmtDecimal(t.rate, 3, { trim: true })}%)</option>)}
          </select>
        </Field>
        <Field label="سعر الحبة"><input className="input" dir="ltr" inputMode="decimal" placeholder="0.000" value={prices.piece} onChange={set('piece')} /></Field>
        <Field label="سعر الكرتونة"><input className="input" dir="ltr" inputMode="decimal" placeholder="0.000" value={prices.carton} onChange={set('carton')} /></Field>
        <Field label="عدد الكراتين"><input className="input" dir="ltr" inputMode="decimal" value={cartons} onChange={(e) => setCartons(num(e.target.value))} /></Field>
        <Field label="حبات زيادة"><input className="input" dir="ltr" inputMode="decimal" placeholder="0" value={pieces} onChange={(e) => setPieces(num(e.target.value))} /></Field>
      </div>
      <div className="mt-4 divide-y divide-line rounded-lg bg-surface-2 px-4 py-2">
        <Row label="مجموع الحبات"><span className="num font-semibold">{fmtQty(milliToStr(total))}</span></Row>
        <Row label="الحبة مع الضريبة"><Money v={priceParts(prices.piece || '0', r, incl).total} /></Row>
        <Row label="الكرتونة مع الضريبة"><Money v={priceParts(prices.carton || '0', r, incl).total} /></Row>
        <Row label="المجموع قبل الضريبة"><Money v={milliToStr(a.net + b.net)} /></Row>
        <Row label="الضريبة"><Money v={milliToStr(a.tax + b.tax)} /></Row>
        <Row label="المجموع الكامل" strong><Money v={milliToStr(a.total + b.total)} cur /></Row>
      </div>
      <p className="mt-2 text-xs text-muted">{incl ? 'الأسعار المكتوبة شاملة الضريبة (حسب إعدادات الشركة).' : 'الأسعار المكتوبة قبل الضريبة (حسب إعدادات الشركة).'}</p>
    </Modal>
  );
}
