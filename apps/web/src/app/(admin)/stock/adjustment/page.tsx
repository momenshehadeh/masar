'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { newLine, StockLine, StockLinesEditor } from '@/components/stock-lines';
import { useToast } from '@/components/toast';
import { Button, Card, ErrorBox, Field, PageHeader } from '@/components/ui';
import { errMsg, post } from '@/lib/api';
import { useProducts, useWarehouses } from '@/lib/data';
import { useApi } from '@/lib/hooks';

export default function AdjustmentPage() {
  const router = useRouter();
  const toast = useToast();
  const whs = useWarehouses();
  const products = useProducts('?active=true');
  const list = (whs.data ?? []).filter((w) => w.type !== 'damaged' && w.is_active);
  const [wh, setWh] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<StockLine[]>([newLine()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (!wh && list[0]) setWh(list[0].id); }, [list, wh]);
  const bal = useApi<any[]>(wh ? `/stock/balances?warehouseId=${wh}` : null);
  const available = useMemo(() => Object.fromEntries((bal.data ?? []).map((b) => [b.product_id, b.qty])), [bal.data]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await post('/stock/adjustments', { warehouseId: wh, notes, lines: lines.map((l) => ({ productId: l.productId, unitId: l.unitId || undefined, qty: l.qty })) });
      toast.success(`تم تسجيل التسوية ${r.number}`);
      router.push(`/stock/documents/${r.id}`);
    } catch (err) { setError(errMsg(err)); setBusy(false); }
  }

  return (
    <>
      <PageHeader title="تسوية جرد" back="/stock" subtitle="أدخل الفرق بين الجرد الفعلي والرصيد: موجب للزيادة وسالب للنقص. يُسجَّل الفرق في حساب فروقات الجرد." />
      <form onSubmit={submit} className="space-y-5">
        {error && <ErrorBox message={error} />}
        <Card bodyClass="grid gap-4 p-4 sm:grid-cols-2">
          <Field label="المستودع" required>
            <select className="input" value={wh} onChange={(e) => setWh(e.target.value)}>{list.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
          </Field>
          <Field label="سبب التسوية" required><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} required placeholder="جرد نهاية الشهر" /></Field>
        </Card>
        <Card title="الأصناف">
          {products.data && <StockLinesEditor lines={lines} setLines={setLines} products={products.data} mode="adjustment" available={available} />}
        </Card>
        <div className="flex justify-end"><Button type="submit" loading={busy} icon="check" size="lg">تسجيل التسوية</Button></div>
      </form>
    </>
  );
}
