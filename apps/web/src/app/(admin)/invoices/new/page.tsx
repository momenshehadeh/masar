'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Combobox } from '@/components/combobox';
import { LineCalc } from '@/components/stock-lines';
import { useToast } from '@/components/toast';
import { Button, Card, ErrorBox, Field, Loading, Money, PageHeader } from '@/components/ui';
import { errMsg, post } from '@/lib/api';
import { Product, usePriceLists, useProducts, useSettings, useUsers, useWarehouses } from '@/lib/data';
import { todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { divRound, estimateLine, milliToStr, toMilli } from '@/lib/money';

interface Line { key: number; productId: string; unitId: string; qty: string; unitPrice: string; discountPct: string }
let seq = 0;
const blank = (): Line => ({ key: ++seq, productId: '', unitId: '', qty: '1', unitPrice: '', discountPct: '' });

function priceOf(p: Product | undefined, priceListId: string | null | undefined, unitId: string) {
  return p?.prices?.find((x) => x.priceListId === priceListId && x.unitId === unitId)?.price ?? '';
}

function ManualInvoiceForm() {
  const router = useRouter();
  const params = useSearchParams();
  const replaceId = params.get('replace');
  const toast = useToast();
  const whs = useWarehouses();
  const users = useUsers();
  const products = useProducts('?active=true');
  const settings = useSettings();
  const lists = usePriceLists();
  const customers = useApi<any[]>('/customers');
  const accounts = useApi<any[]>('/money-accounts');
  const original = useApi<any>(replaceId ? `/invoices/${replaceId}` : null);
  const clientUuid = useRef(crypto.randomUUID());
  const [f, setF] = useState({ customerId: '', warehouseId: '', repId: '', paymentType: 'credit', moneyAccountId: '', issuedOn: todayISO(), notes: '', reason: '' });
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loaded = useRef(false);

  const sources = (whs.data ?? []).filter((w) => w.type !== 'damaged' && w.is_active);
  const wh = sources.find((w) => w.id === f.warehouseId);
  const cust = customers.data?.find((c) => c.id === f.customerId);
  const listId = cust?.price_list_id ?? lists.data?.find((l) => l.is_default)?.id;
  const reps = (users.data ?? []).filter((u) => u.role === 'rep');

  useEffect(() => { if (!replaceId && !f.warehouseId && sources[0]) setF((x) => ({ ...x, warehouseId: sources.find((w) => w.type === 'main')?.id ?? sources[0].id })); }, [sources, f.warehouseId, replaceId]);

  // تعديل فاتورة: نعبّي النموذج من الفاتورة الأصلية
  useEffect(() => {
    const o = original.data;
    if (!o || loaded.current) return;
    loaded.current = true;
    setF((x) => ({ ...x, customerId: o.customer_id, warehouseId: o.warehouse_id, repId: o.rep_id, paymentType: o.payment_type, notes: o.notes ?? '', issuedOn: todayISO() }));
    setLines(o.lines.filter((l: any) => !l.is_bonus || Number(l.unit_price) > 0).map((l: any) => ({
      key: ++seq, productId: l.product_id, unitId: l.unit_id, qty: String(Number(l.qty)), unitPrice: String(Number(l.unit_price)), discountPct: Number(l.discount_pct) ? String(Number(l.discount_pct)) : '',
    })));
  }, [original.data]);

  const includeTax = !!settings.data?.prices_include_tax;
  const totals = useMemo(() => {
    let net = 0n; let tax = 0n; let total = 0n;
    for (const l of lines) {
      const p = products.data?.find((x) => x.id === l.productId);
      if (!p) continue;
      const price = l.unitPrice || priceOf(p, listId, l.unitId);
      const gross = divRound(toMilli(l.qty || '0') * toMilli(price || '0'), 1000n);
      const after = gross - divRound(gross * toMilli(l.discountPct || '0'), 100000n);
      const rate = toMilli(p.tax_rate);
      if (includeTax) {
        const n = divRound(after * 100000n, 100000n + rate);
        net += n; tax += after - n; total += after;
      } else {
        const t = divRound(after * rate, 100000n);
        net += after; tax += t; total += after + t;
      }
    }
    return { net: milliToStr(net), tax: milliToStr(tax), total: milliToStr(total) };
  }, [lines, products.data, listId, includeTax]);

  const set = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!f.customerId) { setError('اختر العميل'); return; }
    const ls = lines.filter((l) => l.productId);
    if (!ls.length) { setError('أضف صنفاً واحداً على الأقل'); return; }
    if (replaceId && f.reason.trim().length < 3) { setError('اكتب سبب التعديل'); return; }
    setBusy(true);
    try {
      const body = {
        clientUuid: clientUuid.current, customerId: f.customerId, warehouseId: f.warehouseId, repId: f.repId || undefined, paymentType: f.paymentType,
        moneyAccountId: f.paymentType === 'cash' && f.moneyAccountId ? f.moneyAccountId : undefined,
        issuedOn: f.issuedOn !== todayISO() ? f.issuedOn : undefined, notes: f.notes || undefined,
        lines: ls.map((l) => ({
          productId: l.productId, unitId: l.unitId || undefined, qty: Number(l.qty),
          unitPrice: l.unitPrice !== '' ? Number(l.unitPrice) : undefined, discountPct: l.discountPct !== '' ? Number(l.discountPct) : undefined,
        })),
      };
      const r = replaceId ? await post(`/invoices/${replaceId}/replace`, { ...body, reason: f.reason }) : await post('/invoices/manual', body);
      toast.success(replaceId ? `تم التعديل: الفاتورة الجديدة ${r.number}` : `تم إصدار الفاتورة ${r.number}`);
      router.push(`/invoices/${r.id}`);
    } catch (err) { setError(errMsg(err)); setBusy(false); }
  }

  if (replaceId && original.loading) return <Loading rows={6} />;
  if (replaceId && original.error) return <ErrorBox message={original.error} />;
  const o = original.data;

  return (
    <>
      <PageHeader
        back={replaceId ? `/invoices/${replaceId}` : '/invoices'}
        title={replaceId ? <>تعديل الفاتورة <span className="num">{o?.number}</span></> : 'فاتورة مبيعات يدوية'}
        subtitle={replaceId
          ? 'الفاتورة القديمة ما بتنحذف: بيصدر عليها إشعار دائن كامل، وبتنعمل فاتورة جديدة بالتعديلات ومربوطة فيها'
          : 'للمحاسب: فاتورة من أي مستودع (مبيعات المكتب، فواتير ورقية). البضاعة بتطلع من المستودع والقيد بينسجل'} />
      {o?.cancelled_at && <ErrorBox message="هذه الفاتورة ملغاة؛ ما بتنعدل" />}
      <form onSubmit={submit} className="space-y-5">
        {error && <ErrorBox message={error} />}
        {replaceId && (
          <Card bodyClass="p-4">
            <Field label="سبب التعديل" required hint="بينكتب بالإشعار الدائن وبسجل العمليات">
              <input className="input" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="مثلاً: الكمية الصحيحة 3 كراتين" />
            </Field>
          </Card>
        )}
        <Card bodyClass="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="العميل" required>
            <Combobox items={(customers.data ?? []).map((c) => ({ id: c.id, label: c.name, sub: c.code }))} value={f.customerId} onChange={(id) => setF({ ...f, customerId: id })} ariaLabel="العميل" required />
          </Field>
          <Field label="من مستودع" required hint={wh?.type === 'van' ? 'سيارة مندوب: البضاعة بتطلع من السيارة' : undefined}>
            <select className="input" value={f.warehouseId} onChange={(e) => setF({ ...f, warehouseId: e.target.value })} required>
              {sources.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </Field>
          <Field label="المندوب" hint="تنحسب له المبيعات والعمولة. فاضي = مندوب السيارة أو العميل">
            <select className="input" value={f.repId} onChange={(e) => setF({ ...f, repId: e.target.value })}>
              <option value="">تلقائي</option>
              {reps.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
            </select>
          </Field>
          <Field label="طريقة الدفع">
            <select className="input" value={f.paymentType} onChange={(e) => setF({ ...f, paymentType: e.target.value })}>
              <option value="credit">آجل (على حساب العميل)</option>
              <option value="cash">نقدي</option>
            </select>
          </Field>
          {f.paymentType === 'cash' && (
            <Field label="المبلغ استلم على" hint={!f.moneyAccountId ? (wh?.type === 'van' ? 'تلقائي: كاش المندوب' : 'تلقائي: الصندوق الرئيسي') : undefined}>
              <select className="input" value={f.moneyAccountId} onChange={(e) => setF({ ...f, moneyAccountId: e.target.value })}>
                <option value="">تلقائي</option>
                {(accounts.data ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="تاريخ الفاتورة" hint="تاريخ سابق للفواتير الورقية؛ الأشهر المقفلة مرفوضة">
            <input className="input" type="date" max={todayISO()} value={f.issuedOn} onChange={(e) => setF({ ...f, issuedOn: e.target.value })} />
          </Field>
          <Field label="ملاحظات"><input className="input" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        </Card>

        <Card title="الأصناف" subtitle={`السعر فاضي = سعر قائمة العميل. ${includeTax ? 'الأسعار شاملة الضريبة.' : 'الأسعار قبل الضريبة.'}`}>
          {!products.data ? <Loading rows={3} /> : (
            <div className="space-y-3 p-3">
              {lines.map((l) => {
                const p = products.data!.find((x) => x.id === l.productId);
                const units = p?.units ?? [];
                const listPrice = priceOf(p, listId, l.unitId);
                return (
                  <div key={l.key} className="grid items-end gap-2 sm:grid-cols-12">
                    <div className="sm:col-span-4">
                      <Combobox items={products.data!.map((x) => ({ id: x.id, label: x.name, sub: x.sku, search: [x.sap_code, x.barcode, ...(x.units ?? []).map((u) => u.barcode)].filter(Boolean).join(' ') }))} value={l.productId} ariaLabel="الصنف"
                        onChange={(id) => { const np = products.data!.find((x) => x.id === id); set(l.key, { productId: id, unitId: np?.units?.find((u) => u.isBase)?.id ?? '', unitPrice: '' }); }} />
                    </div>
                    <select className="input sm:col-span-2" value={l.unitId} onChange={(e) => set(l.key, { unitId: e.target.value, unitPrice: '' })} aria-label="الوحدة">
                      {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                    <input className="input num sm:col-span-1" inputMode="decimal" value={l.qty} onChange={(e) => set(l.key, { qty: e.target.value })} aria-label="الكمية" placeholder="الكمية" />
                    <input className="input num sm:col-span-2" inputMode="decimal" value={l.unitPrice} onChange={(e) => set(l.key, { unitPrice: e.target.value })} aria-label="السعر" placeholder={listPrice || 'السعر'} />
                    <input className="input num sm:col-span-2" inputMode="decimal" value={l.discountPct} onChange={(e) => set(l.key, { discountPct: e.target.value })} aria-label="الخصم %" placeholder="خصم %" />
                    <Button type="button" variant="ghost" icon="x" className="sm:col-span-1" aria-label="حذف السطر" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [blank()]))} />
                    {p && <div className="sm:col-span-12"><LineCalc p={p} unitId={l.unitId} qty={l.qty} price={l.unitPrice || listPrice}
                      tax={milliToStr(estimateLine(l.qty || '0', l.unitPrice || listPrice || '0', l.discountPct || '0', p.tax_rate, includeTax).total)} /></div>}
                  </div>
                );
              })}
              <Button type="button" variant="secondary" size="sm" icon="plus" onClick={() => setLines((ls) => [...ls, blank()])}>صنف آخر</Button>
            </div>
          )}
        </Card>

        <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            <span>قبل الضريبة <Money v={totals.net} cur /></span>
            <span>الضريبة <Money v={totals.tax} cur /></span>
            <span>الإجمالي <Money v={totals.total} cur strong /></span>
          </div>
          <Button type="submit" loading={busy} disabled={!!o?.cancelled_at} icon="check" size="lg">{replaceId ? 'حفظ التعديل' : 'إصدار الفاتورة'}</Button>
        </div>
      </form>
    </>
  );
}

export default function NewInvoicePage() {
  return <Suspense><ManualInvoiceForm /></Suspense>;
}
