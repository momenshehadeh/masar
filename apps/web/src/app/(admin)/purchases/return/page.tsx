'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { Combobox } from '@/components/combobox';
import { useSuppliers } from '@/components/purchases';
import { newLine, StockLine, StockLinesEditor } from '@/components/stock-lines';
import { useToast } from '@/components/toast';
import { Button, Card, ErrorBox, Field, Money, PageHeader } from '@/components/ui';
import { errMsg, post, qs } from '@/lib/api';
import { useProducts, useWarehouses } from '@/lib/data';
import { fmtDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { divRound, milliToStr, toMilli } from '@/lib/money';

function ReturnForm() {
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const whs = useWarehouses();
  const products = useProducts('?active=true');
  const suppliers = useSuppliers();
  const targets = (whs.data ?? []).filter((w) => (w.type === 'main' || w.type === 'branch') && w.is_active);
  const [f, setF] = useState({ supplierId: params.get('supplier') ?? '', warehouseId: '', purchaseId: '', reference: '', notes: '' });
  const [lines, setLines] = useState<StockLine[]>([newLine()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const purchases = useApi<any[]>(f.supplierId ? `/purchases${qs({ supplierId: f.supplierId, type: 'receipt' })}` : null);
  const stock = useApi<any[]>(f.warehouseId ? `/stock/balances?warehouseId=${f.warehouseId}` : null);
  const available = useMemo(() => Object.fromEntries((stock.data ?? []).map((b) => [b.product_id, b.qty])), [stock.data]);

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

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!f.supplierId) { setError('اختر المورد'); return; }
    setBusy(true);
    try {
      const r = await post('/purchase-returns', {
        supplierId: f.supplierId, warehouseId: f.warehouseId, purchaseId: f.purchaseId || undefined, reference: f.reference || undefined, notes: f.notes,
        lines: lines.map((l) => ({ productId: l.productId, unitId: l.unitId || undefined, qty: l.qty, unitCost: l.unitCost || undefined })),
      });
      toast.success(`تم تسجيل مرتجع المشتريات ${r.number}`);
      router.push(`/purchases/${r.id}`);
    } catch (err) { setError(errMsg(err)); setBusy(false); }
  }

  return (
    <>
      <PageHeader title="مرتجع مشتريات" back="/purchases" subtitle="إرجاع بضاعة للمورد: تخرج من المستودع وتُخصم قيمتها من ذمته" />
      <form onSubmit={submit} className="space-y-5">
        {error && <ErrorBox message={error} />}
        <Card bodyClass="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="المورد" required>
            <Combobox items={(suppliers.data ?? []).map((s) => ({ id: s.id, label: s.name, sub: s.code }))} value={f.supplierId}
              onChange={(id) => setF({ ...f, supplierId: id, purchaseId: '' })} ariaLabel="المورد" required />
          </Field>
          <Field label="من المستودع" required>
            <select className="input" value={f.warehouseId} onChange={(e) => setF({ ...f, warehouseId: e.target.value })} required>
              {targets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
          <Field label="فاتورة الشراء الأصلية">
            <select className="input" value={f.purchaseId} onChange={(e) => setF({ ...f, purchaseId: e.target.value })} disabled={!f.supplierId}>
              <option value="">— بدون ربط —</option>
              {purchases.data?.map((p) => <option key={p.id} value={p.id}>{p.number} · {fmtDate(p.doc_date)}{p.reference ? ` · ${p.reference}` : ''}</option>)}
            </select>
          </Field>
          <Field label="رقم إشعار المورد"><input className="input" dir="ltr" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
          <Field label="سبب الإرجاع" required className="sm:col-span-2"><input className="input" value={f.notes} required onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="مثلاً: بضاعة تالفة من المصنع" /></Field>
        </Card>
        <Card title="الأصناف المرتجعة" subtitle="سعر الوحدة = ما يخصمه المورد قبل الضريبة. إن تُرك فارغاً يُستخدم متوسط التكلفة.">
          {products.data && <StockLinesEditor lines={lines} setLines={setLines} products={products.data} mode="purchase_return" available={available} />}
        </Card>
        <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            <span>قبل الضريبة <Money v={totals.net} cur /></span>
            <span>الضريبة <Money v={totals.tax} cur /></span>
            <span>يُخصم من ذمة المورد <Money v={totals.total} cur strong /></span>
          </div>
          <Button type="submit" loading={busy} icon="check" size="lg">حفظ المرتجع</Button>
        </div>
      </form>
    </>
  );
}

export default function PurchaseReturnPage() {
  return <Suspense><ReturnForm /></Suspense>;
}
