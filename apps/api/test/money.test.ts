import { describe, expect, it } from 'vitest';
import { calcLine } from '../src/common/money';

describe('احتساب سطر الفاتورة', () => {
  it('سعر غير شامل للضريبة 16%', () => {
    const r = calcLine({ qty: 3, unitPrice: '4.250', taxRate: 16, pricesIncludeTax: false });
    expect(r.gross.toFixed(3)).toBe('12.750');
    expect(r.tax.toFixed(3)).toBe('2.040');
    expect(r.total.toFixed(3)).toBe('14.790');
  });

  it('خصم مع تقريب لأقرب فلس (نصف للأعلى)', () => {
    const r = calcLine({ qty: 7, unitPrice: '0.335', discountPct: 2.5, taxRate: 16, pricesIncludeTax: false });
    expect(r.gross.toFixed(3)).toBe('2.345');
    expect(r.discount.toFixed(3)).toBe('0.059'); // 0.058625 → 0.059
    expect(r.net.toFixed(3)).toBe('2.286');
    expect(r.tax.toFixed(3)).toBe('0.366'); // 0.36576 → 0.366
    expect(r.total.toFixed(3)).toBe('2.652');
  });

  it('سعر شامل للضريبة: الصافي + الضريبة = المجموع بالضبط', () => {
    const r = calcLine({ qty: 1, unitPrice: '1.000', taxRate: 16, pricesIncludeTax: true });
    expect(r.total.toFixed(3)).toBe('1.000');
    expect(r.net.toFixed(3)).toBe('0.862');
    expect(r.tax.toFixed(3)).toBe('0.138');
  });

  it('صنف معفى', () => {
    const r = calcLine({ qty: 10, unitPrice: '0.500', taxRate: 0, pricesIncludeTax: false });
    expect(r.tax.toFixed(3)).toBe('0.000');
    expect(r.total.toFixed(3)).toBe('5.000');
  });
});
