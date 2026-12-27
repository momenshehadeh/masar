'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { newLine, StockLine, StockLinesEditor } from '@/components/stock-lines';
import { useToast } from '@/components/toast';
import { Button, Card, ErrorBox, Field, PageHeader, Tabs } from '@/components/ui';
import { errMsg, post } from '@/lib/api';
import { useProducts, useWarehouses, Warehouse } from '@/lib/data';
import { useApi } from '@/lib/hooks';
import { STOCK_DOC_TYPE, WAREHOUSE_TYPE } from '@/lib/labels';

type T = 'load' | 'unload' | 'transfer' | 'damage_writeoff';
const RULES: Record<T, { from: (w: Warehouse) => boolean; to: (w: Warehouse) => boolean; hint: string }> = {
  load: { from: (w) => w.type === 'main', to: (w) => w.type === 'van', hint: 'من المستودع الرئيسي إلى سيارة مندوب — يُصرف الأقرب انتهاءً أولاً' },
  unload: { from: (w) => w.type === 'van', to: (w) => w.type === 'main', hint: 'إرجاع بضاعة السيارة إلى المستودع الرئيسي' },
  transfer: { from: (w) => w.type !== 'damaged', to: (w) => w.type !== 'damaged', hint: 'سحب بضاعة من المستودع الرئيسي إلى الثانوي (أو إرجاعها). بدون مورد وبدون قيد محاسبي' },
  damage_writeoff: { from: (w) => w.type !== 'damaged', to: (w) => w.type === 'damaged', hint: 'نقل بضاعة تالفة لمستودع التوالف وتسجيلها خسارة' },
};

function TransferForm() {
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const [type, setType] = useState<T>((params.get('type') as T) in RULES ? (params.get('type') as T) : 'load');
  const whs = useWarehouses();
  const products = useProducts('?active=true');
  const active = (whs.data ?? []).filter((w) => w.is_active);
  const froms = active.filter(RULES[type].from);
  const tos = active.filter(RULES[type].to);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(params.get('to') ?? '');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<StockLine[]>([newLine()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!froms.find((w) => w.id === from)) setFrom(froms[0]?.id ?? '');
    if (!tos.find((w) => w.id === to)) setTo((type === 'transfer' ? tos.find((w) => w.type === 'branch') : tos.find((w) => w.id !== froms[0]?.id))?.id ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, whs.data]);

  const bal = useApi<any[]>(from ? `/stock/balances?warehouseId=${from}` : null);
  const available = useMemo(() => Object.fromEntries((bal.data ?? []).map((b) => [b.product_id, b.qty])), [bal.data]);
  const list = useMemo(() => (products.data ?? []).filter((p) => available[p.id]), [products.data, available]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await post('/stock/transfers', {
        type, fromWarehouseId: from, toWarehouseId: to || undefined, notes: notes || undefined,
        lines: lines.map((l) => ({ productId: l.productId, unitId: l.unitId || undefined, qty: l.qty })),
      });
      toast.success(`تم تسجيل ${STOCK_DOC_TYPE[type]} ${r.number}`);
      router.push(`/stock/documents/${r.id}`);
    } catch (err) { setError(errMsg(err)); setBusy(false); }
  }

  const label = (w: Warehouse) => `${w.name} (${WAREHOUSE_TYPE[w.type]})${w.rep_name && w.type === 'van' && !w.name.includes(w.rep_name) ? ` — ${w.rep_name}` : ''}`;
  return (
    <>
      <PageHeader title={STOCK_DOC_TYPE[type]} back="/stock" subtitle={RULES[type].hint} />
      <Tabs value={type} onChange={(t) => { setType(t); setLines([newLine()]); }}
        tabs={(['transfer', 'load', 'unload', 'damage_writeoff'] as T[]).map((k) => ({ key: k, label: STOCK_DOC_TYPE[k] }))} />
      {type === 'transfer' && whs.data && !whs.data.some((w) => w.type === 'branch' && w.is_active) && (
        <div className="mb-4 rounded-lg bg-info-soft p-3 text-sm">ما في مستودع ثانوي بعد. أضفه من <Link href="/stock/warehouses" className="font-semibold text-brand-fg hover:underline">المستودعات والسيارات</Link>.</div>
      )}
      <form onSubmit={submit} className="space-y-5">
        {error && <ErrorBox message={error} />}
        <Card bodyClass="grid gap-4 p-4 sm:grid-cols-3">
          <Field label="من" required>
            <select className="input" value={from} onChange={(e) => setFrom(e.target.value)} required>
              {froms.map((w) => <option key={w.id} value={w.id}>{label(w)}</option>)}
            </select>
          </Field>
          <Field label="إلى" required>
            <select className="input" value={to} onChange={(e) => setTo(e.target.value)} required>
              {!to && <option value="">اختر المستودع…</option>}
              {tos.filter((w) => w.id !== from).map((w) => <option key={w.id} value={w.id}>{label(w)}</option>)}
            </select>
          </Field>
          <Field label={type === 'damage_writeoff' ? 'سبب الإتلاف' : 'ملاحظات'}><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        </Card>
        <Card title="الأصناف" subtitle="تظهر فقط الأصناف المتوفرة في المستودع المصدر">
          {bal.loading ? <div className="text-sm text-muted">جارٍ تحميل الأرصدة…</div> : list.length === 0 ? <div className="text-sm text-muted">لا يوجد رصيد في المستودع المصدر.</div> :
            <StockLinesEditor lines={lines} setLines={setLines} products={list} mode="transfer" available={available} />}
        </Card>
        <div className="flex justify-end"><Button type="submit" loading={busy} icon="check" size="lg" variant={type === 'damage_writeoff' ? 'danger' : 'primary'}>تسجيل {STOCK_DOC_TYPE[type]}</Button></div>
      </form>
    </>
  );
}

export default function TransferPage() {
  return <Suspense><TransferForm /></Suspense>;
}
