import { useEffect, useMemo, useRef, useState } from 'react';
import { Combobox } from '@/components/combobox';
import { Icon } from '@/components/icons';
import { Badge, Button, cx, EmptyState, ErrorBox, Field, Money, Num } from '@/components/ui';
import { fmtQty } from '@/lib/format';
import { compressImage } from '@/lib/image';
import { REASON_LABEL, REFUND_METHOD } from '@/lib/labels';
import { estimateLine, milliToStr, sumEst, toMilli } from '@/lib/money';
import { locate } from '../lib/locate';
import { baseQty, priceFor } from '../lib/pricing';
import { navigate } from '../lib/router';
import { useStore } from '../lib/store';
import type { DocLine } from '../lib/types';

interface Line { key: number; productId: string; unitId: string; qty: string; reasonCode: string; photo: Blob | null }
let seq = 1;
const blank = (): Line => ({ key: seq++, productId: '', unitId: '', qty: '', reasonCode: '', photo: null });

/** صورة التالف تُحفظ على الجهاز وتُرفع مع المستند عند المزامنة */
function PhotoField({ photo, onChange }: { photo: Blob | null; onChange: (b: Blob | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const url = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) onChange(await compressImage(f));
  }
  return (
    <div>
      <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" onChange={pick} aria-label="صورة التالف" />
      {url ? (
        <div className="flex items-center gap-3">
          <img src={url} alt="صورة التالف" className="h-20 w-20 rounded-lg border border-line object-cover" />
          <div className="flex flex-col gap-1">
            <span className="text-xs text-ok">✓ الصورة محفوظة</span>
            <Button type="button" size="sm" variant="secondary" onClick={() => input.current?.click()}>تغيير</Button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => input.current?.click()}
          className="flex h-20 w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-bad/50 bg-bad-soft text-sm font-semibold text-bad">
          <Icon name="camera" size={22} /> التقط صورة التالف (إلزامية)
        </button>
      )}
    </div>
  );
}

export function ReturnPage({ id, kind }: { id: string; kind: 'return' | 'damage' }) {
  const { view, bundle, addDoc } = useStore();
  const isDamage = kind === 'damage';
  const c = view?.byCustomer.get(id);
  const [refund, setRefund] = useState<'credit' | 'cash'>('credit');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const products = useMemo(() => (view?.products ?? []).filter((p) => p.units?.length), [view]);
  if (!c || !bundle || !view) return <EmptyState title="العميل غير موجود" icon="users" />;
  const upd = (i: number, p: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const incl = bundle.company.prices_include_tax;

  const priced = lines.map((l) => {
    const p = view.byProduct.get(l.productId);
    const u = p?.units?.find((x) => x.unitId === l.unitId);
    const price = p && u ? priceFor(bundle, c.price_list_id, p, u) ?? '0' : '0';
    return { l, p, u, price, est: estimateLine(l.qty || '0', price, '0', p?.tax_rate ?? '0', incl) };
  });
  const est = sumEst(priced.filter((x) => x.p && x.l.qty).map((x) => x.est));
  const valid = lines.every((l) => l.productId && l.unitId && toMilli(l.qty) > 0n && l.reasonCode && (!isDamage || l.photo));

  async function submit() {
    setError(null);
    setBusy(true);
    const loc = await locate(bundle!, c!);
    if (loc.error) { setError(loc.error); setBusy(false); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const photos: Record<number, Blob> = {};
    lines.forEach((l, i) => { if (l.photo) photos[i] = l.photo; });
    const docLines: DocLine[] = priced.map((x) => ({
      productId: x.l.productId, name: x.p!.name, unitId: x.l.unitId, unitName: x.u!.name, qty: x.l.qty, baseQty: baseQty(x.l.qty, x.u!.factor),
      price: x.price, discountPct: '0', total: milliToStr(x.est.total), reasonCode: x.l.reasonCode,
    }));
    const d = await addDoc({
      type: 'return', customerId: c!.id, customerName: c!.name, photos,
      payload: {
        kind, customerId: c!.id, refundMethod: refund, notes: notes.trim() || null, lat: loc.pos?.lat ?? null, lng: loc.pos?.lng ?? null,
        lines: lines.map((l) => ({ productId: l.productId, unitId: l.unitId, qty: l.qty, reasonCode: l.reasonCode, photoUrl: null })),
      },
      view: { kind, refundMethod: refund, lines: docLines, total: milliToStr(est.total), distanceM: loc.distance },
    });
    navigate(`/doc/${d.localId}?new=1`, { replace: true });
  }

  return (
    <div className="space-y-4">
      <a href={`#/c/${id}`} className="inline-flex items-center gap-1 text-sm text-muted"><Icon name="chevronRight" size={16} /> {c.name}</a>
      <h1 className="text-xl font-bold">{isDamage ? 'تسجيل تالف' : 'تسجيل مرتجع'}
        <span className="block text-sm font-normal text-muted">{isDamage ? 'بضاعة تالفة من السوق — تذهب لمستودع التوالف بعد الاعتماد. صورة لكل صنف إلزامية.' : 'بضاعة صالحة تعود للسيارة بعد الاعتماد.'}</span>
      </h1>
      {error && <ErrorBox message={error} />}

      {lines.map((l, i) => {
        const p = view.byProduct.get(l.productId);
        return (
          <section key={l.key} className="card space-y-3 p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">الصنف <Num>{i + 1}</Num></span>
              {lines.length > 1 && <button type="button" onClick={() => setLines(lines.filter((_, j) => j !== i))} className="text-xs text-bad">حذف</button>}
            </div>
            <Combobox items={products.map((x) => ({ id: x.id, label: x.name, sub: x.sku }))} value={l.productId} ariaLabel="الصنف" placeholder="اختر الصنف"
              onChange={(pid) => { const np = view.byProduct.get(pid)!; upd(i, { productId: pid, unitId: (np.units!.find((u) => u.isBase) ?? np.units![0]).unitId }); }} />
            {p && (
              <div className="flex flex-wrap items-center gap-2">
                {p.units!.map((u) => (
                  <button key={u.unitId} type="button" onClick={() => upd(i, { unitId: u.unitId })}
                    className={cx('h-11 rounded-lg border px-3 text-sm', u.unitId === l.unitId ? 'border-brand-fg bg-brand-soft font-semibold text-brand-fg' : 'border-line-strong')}>
                    {u.name}{!u.isBase && <span className="text-xs text-muted"> ×<Num>{fmtQty(u.factor)}</Num></span>}
                  </button>
                ))}
                <input className="input h-11 w-24 text-center" dir="ltr" inputMode="decimal" placeholder="الكمية" aria-label="الكمية" value={l.qty} onChange={(e) => upd(i, { qty: e.target.value.replace(/[^\d.]/g, '') })} />
              </div>
            )}
            <div>
              <div className="mb-1.5 text-sm font-medium">السبب</div>
              <div className="flex flex-wrap gap-1.5">
                {bundle.returnReasons[kind].map((r) => (
                  <button key={r} type="button" onClick={() => upd(i, { reasonCode: r })}
                    className={cx('h-10 rounded-full border px-3 text-sm', l.reasonCode === r ? (isDamage ? 'border-bad bg-bad-soft font-semibold text-bad' : 'border-brand-fg bg-brand-soft font-semibold text-brand-fg') : 'border-line-strong')}>
                    {REASON_LABEL[r] ?? r}
                  </button>
                ))}
              </div>
            </div>
            {isDamage && <PhotoField photo={l.photo} onChange={(b) => upd(i, { photo: b })} />}
          </section>
        );
      })}
      <Button variant="secondary" size="lg" className="w-full" icon="plus" onClick={() => setLines([...lines, blank()])}>إضافة صنف آخر</Button>

      <section className="card space-y-3 p-4">
        <div className="text-sm font-semibold">طريقة الاسترداد</div>
        <div className="grid grid-cols-2 gap-2">
          {(['credit', 'cash'] as const).map((m) => (
            <button key={m} type="button" onClick={() => setRefund(m)}
              className={cx('h-12 rounded-lg border font-semibold', refund === m ? 'border-brand-fg bg-brand-soft text-brand-fg' : 'border-line-strong')}>{REFUND_METHOD[m]}</button>
          ))}
        </div>
        <Field label="ملاحظات"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} /></Field>
        <div className="flex items-center justify-between rounded-lg bg-surface-2 p-3 text-sm">
          <span>القيمة <Badge tone="warn">تقديري</Badge></span><Money v={milliToStr(est.total)} cur strong />
        </div>
      </section>

      <Button size="xl" className="w-full" variant={isDamage ? 'danger' : 'primary'} icon="check" loading={busy} disabled={!valid} onClick={submit}>
        حفظ {isDamage ? 'التالف' : 'المرتجع'} للاعتماد
      </Button>
      {!valid && <p className="text-center text-xs text-muted">أكمل الصنف والكمية والسبب{isDamage ? ' والصورة' : ''} لكل سطر</p>}
    </div>
  );
}
