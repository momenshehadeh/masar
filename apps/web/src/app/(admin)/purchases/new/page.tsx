'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { Combobox } from '@/components/combobox';
import { SupplierModal, useSuppliers } from '@/components/purchases';
import { newLine, StockLine, StockLinesEditor } from '@/components/stock-lines';
import { useToast } from '@/components/toast';
import { Button, Card, ErrorBox, Field, Money, PageHeader } from '@/components/ui';
import { errMsg, post } from '@/lib/api';
import { useProducts, useWarehouses } from '@/lib/data';
import { todayISO } from '@/lib/format';
import { divRound, milliToStr, toMilli } from '@/lib/money';

function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function PurchaseForm() {
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const whs = useWarehouses();
  const products = useProducts('?active=true');
  const suppliers = useSuppliers();
  const targets = (whs.data ?? []).filter((w) => w.type === 'main' && w.is_active);
  const [f, setF] = useState({ supplierId: params.get('supplier') ?? '', warehouseId: '', reference: '', docDate: todayISO(), dueDate: '', notes: '' });
  const [lines, setLines] = useState<StockLine[]>([newLine()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newSupplier, setNewSupplier] = useState(false);
  const sup = suppliers.data?.find((s) => s.id === f.supplierId);

  useEffect(() => { if (!f.warehouseId && targets[0]) setF((x) => ({ ...x, warehouseId: targets[0].id })); }, [targets, f.warehouseId]);

  const totals = useMemo(() => {
    let net = 0n; let tax = 0n;
    for (const l of lines) {
      const amount = divRound(toMilli(l.qty) * toMilli(l.unitCost), 1000n);
      const rate = products.data?.find((p) => p.id === l.productId)?.tax_rate ?? '0';
      net += amount;
      tax += divRound(amount * toMilli(rate), 100000n);
    }
    return { net: milliToStr(net), tax: milliToStr(tax), total: milliToStr(net + tax) };
  }, [lines, products.data]);

  const autoDue = sup ? addDays(f.docDate || todayISO(), sup.payment_terms_days) : '';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!f.supplierId) { setError('اختر المورد'); return; }
    setBusy(true);
    try {
      const sameDay = f.docDate === todayISO();
      const r = await post('/purchases', {
        supplierId: f.supplierId, warehouseId: f.warehouseId, reference: f.reference || undefined, notes: f.notes || undefined,
        docDate: sameDay ? undefined : new Date(`${f.docDate}T09:00:00`).toISOString(), dueDate: f.dueDate || undefined,
        lines: lines.map((l) => ({ productId: l.productId, unitId: l.unitId || undefined, qty: l.qty, unitCost: l.unitCost, batchNo: l.batchNo || undefined, expiryDate: l.expiryDate || undefined, productionDate: l.productionDate || undefined })),
      });
      toast.success(`تم تسجيل استلام البضاعة ${r.number}`);
      router.push(`/purchases/${r.id}`);
    } catch (err) { setError(errMsg(err)); setBusy(false); }
  }

  return (
    <>
      <PageHeader title="استلام بضاعة من مورد" back="/purchases" subtitle="البضاعة تدخل المستودع، ويتحدّث متوسط التكلفة، وتُسجَّل القيمة على ذمة المورد" />
      <form onSubmit={submit} className="space-y-5">
        {error && <ErrorBox message={error} />}
        <Card bodyClass="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="المورد" required hint={sup ? <>المستحق له حالياً <Money v={sup.balance} cur /></> : <button type="button" className="text-brand-fg hover:underline" onClick={() => setNewSupplier(true)}>+ مورد جديد</button>}>
            <Combobox items={(suppliers.data ?? []).map((s) => ({ id: s.id, label: s.name, sub: s.code }))} value={f.supplierId} onChange={(id) => setF({ ...f, supplierId: id })} ariaLabel="المورد" required />
          </Field>
          <Field label="المستودع المستلم" required hint="المورد بيسلّم المستودع الرئيسي. الثانوي بيتعبّى بـ«سحب من المستودع»">
            <select className="input" value={f.warehouseId} onChange={(e) => setF({ ...f, warehouseId: e.target.value })} required>
              {targets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
          <Field label="رقم فاتورة المورد"><input className="input" dir="ltr" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
          <Field label="تاريخ الفاتورة"><input className="input" type="date" max={todayISO()} value={f.docDate} onChange={(e) => setF({ ...f, docDate: e.target.value })} /></Field>
          <Field label="تاريخ الاستحقاق" hint={sup && !f.dueDate ? `تلقائياً بعد ${sup.payment_terms_days} يوم` : undefined}>
            <input className="input" type="date" value={f.dueDate || autoDue} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
          </Field>
          <Field label="ملاحظات"><input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        </Card>
        <Card title="الأصناف" subtitle="تكلفة الوحدة المختارة قبل الضريبة. الضريبة تُحسب من فئة ضريبة كل صنف.">
          {products.data && <StockLinesEditor lines={lines} setLines={setLines} products={products.data} mode="receipt" />}
        </Card>
        <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            <span>قبل الضريبة <Money v={totals.net} cur /></span>
            <span>الضريبة <Money v={totals.tax} cur /></span>
            <span>الإجمالي <Money v={totals.total} cur strong /></span>
          </div>
          <Button type="submit" loading={busy} icon="check" size="lg">حفظ الاستلام</Button>
        </div>
      </form>
      {newSupplier && <SupplierModal onClose={() => setNewSupplier(false)} onDone={(s) => { setNewSupplier(false); suppliers.reload(); setF((x) => ({ ...x, supplierId: s.id })); }} />}
    </>
  );
}

export default function NewPurchasePage() {
  return <Suspense><PurchaseForm /></Suspense>;
}
