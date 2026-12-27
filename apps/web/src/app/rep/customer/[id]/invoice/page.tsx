'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Icon } from '@/components/icons';
import { matches } from '@/components/col-filter';
import { SignaturePad } from '@/components/signature-pad';
import { Badge, Button, cx, EmptyState, ErrorBox, Loading, Money, Num, SearchInput } from '@/components/ui';
import { errMsg, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Settings } from '@/lib/data';
import { fmtDecimal, fmtQty } from '@/lib/format';
import { getPosition, uuid } from '@/lib/geo';
import { useApi } from '@/lib/hooks';
import { priceParts } from '@/lib/pack';
import { estimateLine, milliToStr, sumEst, toMilli } from '@/lib/money';

interface CatUnit { unitId: string; name: string; factor: string; isBase: boolean; price: string | null }
interface CatItem { id: string; sku: string; barcode: string | null; sap_code?: string | null; name: string; category: string | null; base_unit: string; tax_rate: string; van_qty: string; units: CatUnit[] }
interface CartLine { unitId: string; qty: string; discountPct: string }

function Stepper({ value, onChange, max }: { value: string; onChange: (v: string) => void; max?: bigint }) {
  const n = toMilli(value);
  const step = (d: number) => {
    const next = n + BigInt(d) * 1000n;
    onChange(next <= 0n ? '' : milliToStr(next).replace(/\.000$/, ''));
  };
  return (
    <div className="flex items-center overflow-hidden rounded-lg border border-line-strong">
      <button type="button" className="flex h-11 w-11 items-center justify-center text-lg active:bg-surface-3" onClick={() => step(-1)} aria-label="إنقاص"><Icon name="minus" /></button>
      <input className="h-11 w-14 border-x border-line bg-surface text-center font-semibold tabular-nums outline-none" dir="ltr" inputMode="decimal" value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ''))} placeholder="0" aria-label="الكمية" />
      <button type="button" className="flex h-11 w-11 items-center justify-center text-lg text-brand-fg active:bg-surface-3 disabled:opacity-40" onClick={() => step(1)} aria-label="زيادة"
        disabled={max !== undefined && n + 1000n > max}><Icon name="plus" /></button>
    </div>
  );
}

export default function RepInvoicePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const customer = useApi<any>(`/customers/${id}`);
  const catalog = useApi<CatItem[]>(`/rep/catalog?customerId=${id}`);
  const settings = useApi<Settings>('/settings');
  const [cart, setCart] = useState<Record<string, CartLine>>({});
  const [step, setStep] = useState<'items' | 'review'>('items');
  const [search, setSearch] = useState('');
  const [paymentType, setPT] = useState<'cash' | 'credit'>('cash');
  const [signature, setSignature] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [clientUuid] = useState(uuid);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const maxDisc = Number(user?.max_discount_pct ?? 0);
  const incl = !!settings.data?.prices_include_tax;

  const byId = useMemo(() => Object.fromEntries((catalog.data ?? []).map((p) => [p.id, p])), [catalog.data]);
  const lines = Object.entries(cart).filter(([, l]) => toMilli(l.qty) > 0n).map(([pid, l]) => {
    const p = byId[pid];
    const u = p?.units.find((x) => x.unitId === l.unitId) ?? p?.units[0];
    const est = estimateLine(l.qty, u?.price ?? '0', l.discountPct || '0', p?.tax_rate ?? '0', incl);
    const baseQty = (toMilli(l.qty) * toMilli(u?.factor ?? '1')) / 1000n;
    const over = p ? baseQty > toMilli(p.van_qty) : false;
    return { pid, p, u, l, est, over };
  }).filter((x) => x.p);
  const totals = sumEst(lines.map((x) => x.est));
  const anyOver = lines.some((x) => x.over);
  const noPrice = lines.some((x) => !x.u?.price);
  const discBad = lines.some((x) => Number(x.l.discountPct || 0) > maxDisc);

  const filtered = useMemo(() => {
    return (catalog.data ?? []).filter((p) => !search.trim() || matches(`${p.name} ${p.sku} ${p.sap_code ?? ''} ${p.barcode ?? ''}`, search));
  }, [catalog.data, search]);

  const setLine = (pid: string, patch: Partial<CartLine>) => {
    const p = byId[pid];
    setCart((c) => ({ ...c, [pid]: { unitId: c[pid]?.unitId ?? p.units.find((u) => u.isBase)?.unitId ?? p.units[0].unitId, qty: c[pid]?.qty ?? '', discountPct: c[pid]?.discountPct ?? '', ...patch } }));
  };

  const cu = customer.data;
  const creditLimit = cu ? toMilli(cu.credit_limit) : 0n;
  const availableCredit = cu ? creditLimit - toMilli(cu.balance) : 0n;

  async function submit() {
    setError(null);
    setBusy('loc');
    const pos = await getPosition();
    setBusy('send');
    try {
      const inv = await post('/invoices', {
        clientUuid, customerId: id, paymentType, lat: pos?.lat ?? null, lng: pos?.lng ?? null,
        signatureData: signature, notes: notes.trim() || null,
        lines: lines.map((x) => ({ productId: x.pid, unitId: x.u!.unitId, qty: x.l.qty, ...(x.l.discountPct ? { discountPct: Number(x.l.discountPct) } : {}) })),
      });
      router.replace(`/rep/invoice/${inv.id}?new=1`);
    } catch (e) {
      setError(errMsg(e));
      setBusy(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  if (customer.error || catalog.error) return <ErrorBox message={(customer.error || catalog.error)!} />;
  if (!cu || !catalog.data || !settings.data) return <Loading rows={6} />;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        {step === 'items'
          ? <Link href={`/rep/customer/${id}`} className="inline-flex items-center gap-1 text-sm text-muted"><Icon name="chevronRight" size={16} /> {cu.name}</Link>
          : <button onClick={() => setStep('items')} className="inline-flex items-center gap-1 text-sm text-muted"><Icon name="chevronRight" size={16} /> تعديل الأصناف</button>}
        <Badge tone="brand">{step === 'items' ? 'الخطوة 1 من 2' : 'الخطوة 2 من 2'}</Badge>
      </div>
      <h1 className="text-xl font-bold">{step === 'items' ? 'فاتورة جديدة' : 'مراجعة وإصدار'}<span className="block text-sm font-normal text-muted">{cu.name}</span></h1>
      {error && <ErrorBox message={error} />}

      {step === 'items' && (
        <>
          <SearchInput value={search} onChange={setSearch} placeholder="ابحث باسم الصنف أو الرمز أو الباركود" />
          {filtered.length === 0 ? <EmptyState title="لا توجد أصناف" icon="tag" /> : (
            <ul className="space-y-2.5">
              {filtered.map((p) => {
                const line = cart[p.id];
                const unit = p.units.find((u) => u.unitId === line?.unitId) ?? p.units.find((u) => u.isBase) ?? p.units[0];
                const vanBase = toMilli(p.van_qty);
                const maxUnits = (vanBase * 1000n) / toMilli(unit.factor);
                const inCart = line && toMilli(line.qty) > 0n;
                const out = vanBase <= 0n;
                const full = unit.price ? priceParts(unit.price, p.tax_rate, incl) : null;
                return (
                  <li key={p.id} className={cx('card p-3.5', inCart && 'border-brand-fg ring-1 ring-brand-fg/30', out && 'opacity-55')}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold leading-snug">{p.name}</div>
                        <div className="text-xs text-muted"><Num>{p.sku}</Num> · {out ? <span className="text-bad">غير متوفر في السيارة</span> : <>في السيارة <Num>{fmtQty(p.van_qty)}</Num> {p.base_unit}</>}</div>
                      </div>
                      <div className="text-left">
                        {full ? <Money v={full.total} strong /> : <span className="text-xs text-bad">بدون سعر</span>}
                        <div className="text-[0.7rem] text-muted">{unit.name} مع الضريبة</div>
                        {full && <div className="text-[0.7rem] text-muted"><Money v={full.net} /> + ضريبة <Money v={full.tax} /></div>}
                      </div>
                    </div>
                    {!out && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex gap-1.5">
                          {p.units.map((u) => (
                            <button key={u.unitId} type="button" onClick={() => setLine(p.id, { unitId: u.unitId })}
                              className={cx('h-11 rounded-lg border px-3 text-sm', u.unitId === unit.unitId ? 'border-brand-fg bg-brand-soft font-semibold text-brand-fg' : 'border-line-strong')}>
                              {u.name}{!u.isBase && <span className="text-xs text-muted"> ×<Num>{fmtQty(u.factor)}</Num></span>}
                            </button>
                          ))}
                        </div>
                        <Stepper value={line?.qty ?? ''} onChange={(v) => setLine(p.id, { qty: v, unitId: unit.unitId })} max={maxUnits} />
                      </div>
                    )}
                    {p.barcode && <div className="mt-2 border-t border-line pt-1.5 text-xs text-muted">الباركود <Num>{p.barcode}</Num></div>}
                  </li>
                );
              })}
            </ul>
          )}
          <div className="h-16" />
          <div className="fixed inset-x-0 z-20 px-4" style={{ bottom: 'calc(4.5rem + env(safe-area-inset-bottom))' }}>
            <div className="mx-auto flex max-w-xl items-center gap-3 rounded-xl bg-brand p-3 text-white shadow-xl">
              <div className="min-w-0 flex-1">
                <div className="text-xs opacity-80"><Num>{lines.length}</Num> صنف · تقديري</div>
                <div className="text-lg font-bold"><span className="num">{fmtDecimal(milliToStr(totals.total), 3)}</span> <span className="text-xs font-normal">د.أ</span></div>
              </div>
              <Button variant="accent" size="lg" disabled={!lines.length} onClick={() => { setStep('review'); window.scrollTo({ top: 0 }); }}>مراجعة <Icon name="chevronLeft" /></Button>
            </div>
          </div>
        </>
      )}

      {step === 'review' && (
        <>
          <section className="card divide-y divide-line">
            {lines.map((x) => (
              <div key={x.pid} className="p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium">{x.p.name}</div>
                    <div className="text-xs text-muted"><Num>{fmtQty(x.l.qty)}</Num> {x.u!.name} × <Money v={x.u!.price} /></div>
                    {x.over && <div className="mt-1 text-xs font-medium text-bad">الكمية أكبر من المتوفر في السيارة</div>}
                  </div>
                  <div className="text-left"><Money v={milliToStr(x.est.total)} strong />{x.est.discount > 0n && <div className="text-[0.7rem] text-ok">خصم <Money v={milliToStr(x.est.discount)} /></div>}</div>
                </div>
                {maxDisc > 0 && (
                  <label className="mt-2 flex items-center gap-2 text-xs text-muted">
                    خصم %
                    <input className="input h-9 min-h-0 w-20 py-1" dir="ltr" inputMode="decimal" value={x.l.discountPct}
                      onChange={(e) => setLine(x.pid, { discountPct: e.target.value.replace(/[^\d.]/g, '') })} placeholder="0" />
                    <span>حتى <Num>{fmtDecimal(maxDisc, 2, { trim: true })}%</Num></span>
                    {Number(x.l.discountPct || 0) > maxDisc && <span className="text-bad">يتجاوز صلاحيتك</span>}
                  </label>
                )}
              </div>
            ))}
          </section>

          <section className="card p-4">
            <div className="mb-2 text-sm font-semibold">طريقة الدفع</div>
            <div className="grid grid-cols-2 gap-2">
              {(['cash', 'credit'] as const).map((t) => {
                const disabled = t === 'credit' && creditLimit <= 0n;
                return (
                  <button key={t} type="button" disabled={disabled} onClick={() => setPT(t)}
                    className={cx('h-14 rounded-lg border text-base font-semibold disabled:opacity-40', paymentType === t ? 'border-brand-fg bg-brand-soft text-brand-fg' : 'border-line-strong')}>
                    {t === 'cash' ? 'نقدي' : 'آجل (ذمم)'}
                  </button>
                );
              })}
            </div>
            {creditLimit <= 0n && <p className="mt-2 text-xs text-muted">العميل نقدي فقط.</p>}
            {paymentType === 'credit' && (
              <p className={cx('mt-2 text-xs', totals.total > availableCredit ? 'font-medium text-bad' : 'text-muted')}>
                المتاح من الائتمان <Money v={milliToStr(availableCredit > 0n ? availableCredit : 0n)} cur />{totals.total > availableCredit && ' — الفاتورة تتجاوز الحد وسيرفضها النظام'}
              </p>
            )}
          </section>

          <section className="card p-4">
            <div className="mb-2 flex items-center justify-between text-sm font-semibold">المجاميع <Badge tone="warn">تقديري</Badge></div>
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between"><dt className="text-muted">الإجمالي</dt><dd><Money v={milliToStr(totals.gross)} /></dd></div>
              {totals.discount > 0n && <div className="flex justify-between"><dt className="text-muted">الخصم</dt><dd><Money v={milliToStr(totals.discount)} /></dd></div>}
              <div className="flex justify-between"><dt className="text-muted">الصافي</dt><dd><Money v={milliToStr(totals.net)} /></dd></div>
              <div className="flex justify-between"><dt className="text-muted">الضريبة</dt><dd><Money v={milliToStr(totals.tax)} /></dd></div>
              <div className="flex justify-between border-t border-line pt-2 text-lg font-bold"><dt>المجموع</dt><dd><Money v={milliToStr(totals.total)} cur /></dd></div>
            </dl>
            <p className="mt-2 text-[0.7rem] text-muted">المبالغ النهائية يحسبها النظام عند الإصدار.</p>
          </section>

          <section className="card p-4">
            <div className="mb-2 text-sm font-semibold">توقيع العميل</div>
            <SignaturePad onChange={setSignature} />
            <label className="mt-3 block text-sm">
              <span className="mb-1 block font-medium">ملاحظات</span>
              <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
            </label>
          </section>

          <Button size="xl" className="w-full" icon="check" loading={!!busy} disabled={!lines.length || anyOver || noPrice || discBad} onClick={submit}>
            {busy === 'loc' ? 'جارٍ تحديد الموقع…' : busy === 'send' ? 'جارٍ الإصدار…' : 'إصدار الفاتورة'}
          </Button>
        </>
      )}
    </div>
  );
}
