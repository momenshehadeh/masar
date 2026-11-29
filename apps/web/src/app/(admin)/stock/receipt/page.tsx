'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { newLine, StockLine, StockLinesEditor } from '@/components/stock-lines';
import { useToast } from '@/components/toast';
import { Button, Card, ErrorBox, Field, Money, PageHeader } from '@/components/ui';
import { errMsg, post } from '@/lib/api';
import { useProducts, useWarehouses } from '@/lib/data';
import { milliToStr, divRound, toMilli } from '@/lib/money';

export default function ReceiptPage() {
  const router = useRouter();
  const toast = useToast();
  const whs = useWarehouses();
  const products = useProducts('?active=true');
  const targets = (whs.data ?? []).filter((w) => (w.type === 'main' || w.type === 'branch') && w.is_active);
  const [f, setF] = useState({ warehouseId: '', supplierName: '', reference: '', inputTax: '', notes: '' });
  const [lines, setLines] = useState<StockLine[]>([newLine()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (!f.warehouseId && targets[0]) setF((x) => ({ ...x, warehouseId: targets[0].id })); }, [targets, f.warehouseId]);
  const total = useMemo(() => milliToStr(lines.reduce((a, l) => a + divRound(toMilli(l.qty) * toMilli(l.unitCost), 1000n), 0n)), [lines]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await post('/stock/receipts', {
        warehouseId: f.warehouseId, supplierName: f.supplierName, reference: f.reference || undefined, notes: f.notes || undefined,
        inputTax: f.inputTax || undefined,
        lines: lines.map((l) => ({ productId: l.productId, unitId: l.unitId || undefined, qty: l.qty, unitCost: l.unitCost, batchNo: l.batchNo || undefined, expiryDate: l.expiryDate || undefined })),
      });
      toast.success(`تم تسجيل الاستلام ${r.number}`);
      router.push(`/stock/documents/${r.id}`);
    } catch (err) { setError(errMsg(err)); setBusy(false); }
  }

  return (
    <>
      <PageHeader title="استلام بضاعة من مورد" back="/stock" subtitle="يُضاف للمخزون ويُحدَّث متوسط التكلفة ويُسجَّل قيد على ذمم الموردين" />
      <form onSubmit={submit} className="space-y-5">
        {error && <ErrorBox message={error} />}
        <Card bodyClass="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="المستودع المستلم" required>
            <select className="input" value={f.warehouseId} onChange={(e) => setF({ ...f, warehouseId: e.target.value })} required>
              {targets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
          <Field label="المورد" required><input className="input" value={f.supplierName} onChange={(e) => setF({ ...f, supplierName: e.target.value })} required /></Field>
          <Field label="رقم فاتورة المورد"><input className="input" dir="ltr" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
          <Field label="ضريبة المدخلات (د.أ)" hint="ضريبة المبيعات المدفوعة للمورد"><input className="input" dir="ltr" inputMode="decimal" value={f.inputTax} onChange={(e) => setF({ ...f, inputTax: e.target.value })} placeholder="0.000" /></Field>
          <Field label="ملاحظات" className="sm:col-span-2 lg:col-span-4"><input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        </Card>
        <Card title="الأصناف" subtitle="تكلفة الوحدة المختارة قبل الضريبة">
          {products.data && <StockLinesEditor lines={lines} setLines={setLines} products={products.data} mode="receipt" />}
        </Card>
        <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="text-sm">إجمالي التكلفة <Money v={total} cur strong /> {f.inputTax && <>+ ضريبة <Money v={f.inputTax} cur /></>}</div>
          <Button type="submit" loading={busy} icon="check" size="lg">تسجيل الاستلام</Button>
        </div>
      </form>
    </>
  );
}
