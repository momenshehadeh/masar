'use client';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useRef, useState } from 'react';
import { Combobox } from '@/components/combobox';
import { Icon } from '@/components/icons';
import { useToast } from '@/components/toast';
import { Badge, Button, cx, ErrorBox, Field, Loading, Money, Num, Spinner } from '@/components/ui';
import { errMsg, fileUrl, post, qs, upload } from '@/lib/api';
import { Settings } from '@/lib/data';
import { fmtDate, fmtQty } from '@/lib/format';
import { getPosition, uuid } from '@/lib/geo';
import { useApi } from '@/lib/hooks';
import { compressImage } from '@/lib/image';
import { REASON_LABEL, REFUND_METHOD, RETURN_STATUS } from '@/lib/labels';
import { estimateLine, milliToStr, sumEst } from '@/lib/money';

interface Line { key: string; productId: string; unitId: string; qty: string; reasonCode: string; photoUrl: string | null; uploading?: boolean }
let seq = 1;
const blank = (): Line => ({ key: String(seq++), productId: '', unitId: '', qty: '', reasonCode: '', photoUrl: null });

function PhotoField({ line, onChange, onUploading }: { line: Line; onChange: (url: string | null) => void; onUploading: (b: boolean) => void }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    onUploading(true);
    try { onChange(await upload(await compressImage(f))); } catch (err) { toast.error(errMsg(err)); } finally { onUploading(false); }
  }
  return (
    <div>
      <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" onChange={pick} aria-label="صورة التالف" />
      {line.photoUrl ? (
        <div className="flex items-center gap-3">
          <img src={fileUrl(line.photoUrl)} alt="صورة التالف" className="h-20 w-20 rounded-lg border border-line object-cover" />
          <div className="flex flex-col gap-1">
            <span className="text-xs text-ok">✓ تم رفع الصورة</span>
            <Button type="button" size="sm" variant="secondary" onClick={() => input.current?.click()}>تغيير</Button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => input.current?.click()} disabled={line.uploading}
          className="flex h-20 w-full items-center justify-center gap-2 rounded-lg border-2 border-dashed border-bad/50 bg-bad-soft text-sm font-semibold text-bad">
          {line.uploading ? <><Spinner /> جارٍ الرفع…</> : <><Icon name="camera" size={22} /> التقط صورة التالف (إلزامية)</>}
        </button>
      )}
    </div>
  );
}

function ReturnForm() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const kind = params.get('kind') === 'damage' ? 'damage' : 'return';
  const isDamage = kind === 'damage';
  const customer = useApi<any>(`/customers/${id}`);
  const catalog = useApi<any[]>(`/rep/catalog?customerId=${id}`);
  const reasons = useApi<Record<string, string[]>>('/returns/reasons');
  const settings = useApi<Settings>('/settings');
  const invoices = useApi<any[]>(`/invoices${qs({ customerId: id, limit: 30 })}`);
  const [originalId, setOriginal] = useState('');
  const original = useApi<any>(originalId ? `/invoices/${originalId}` : null);
  const [refund, setRefund] = useState<'credit' | 'cash'>('credit');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [clientUuid] = useState(uuid);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<any>(null);

  const upd = (i: number, p: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));
  // عند ربط فاتورة أصلية: الأصناف والوحدات من الفاتورة وبأسعارها
  const products = useMemo(() => {
    const cat = catalog.data ?? [];
    if (!originalId || !original.data) return cat;
    const ids = new Set(original.data.lines.map((l: any) => `${l.product_id}|${l.unit_id}`));
    return cat.filter((p) => p.units.some((u: any) => ids.has(`${p.id}|${u.unitId}`)))
      .map((p) => ({ ...p, units: p.units.filter((u: any) => ids.has(`${p.id}|${u.unitId}`)).map((u: any) => ({ ...u, price: original.data.lines.find((l: any) => l.product_id === p.id && l.unit_id === u.unitId)?.unit_price ?? u.price })) }));
  }, [catalog.data, originalId, original.data]);
  const byId = Object.fromEntries(products.map((p) => [p.id, p]));
  const incl = original.data ? original.data.prices_include_tax : !!settings.data?.prices_include_tax;
  const est = sumEst(lines.filter((l) => byId[l.productId] && l.qty).map((l) => {
    const p = byId[l.productId]; const u = p.units.find((x: any) => x.unitId === l.unitId) ?? p.units[0];
    return estimateLine(l.qty, u.price ?? '0', '0', p.tax_rate, incl);
  }));
  const valid = lines.every((l) => l.productId && l.unitId && Number(l.qty) > 0 && l.reasonCode && (!isDamage || l.photoUrl)) && !lines.some((l) => l.uploading);

  async function submit() {
    setError(null);
    setBusy(true);
    const pos = await getPosition();
    try {
      const r = await post('/returns', {
        clientUuid, kind, customerId: id, originalInvoiceId: originalId || null, refundMethod: refund, notes: notes.trim() || null,
        lat: pos?.lat ?? null, lng: pos?.lng ?? null,
        lines: lines.map((l) => ({ productId: l.productId, unitId: l.unitId, qty: l.qty, reasonCode: l.reasonCode, photoUrl: l.photoUrl })),
      });
      setResult(r);
      window.scrollTo({ top: 0 });
    } catch (e) { setError(errMsg(e)); window.scrollTo({ top: 0, behavior: 'smooth' }); } finally { setBusy(false); }
  }

  if (customer.error || catalog.error) return <ErrorBox message={(customer.error || catalog.error)!} />;
  if (!customer.data || !catalog.data || !reasons.data || !settings.data) return <Loading rows={5} />;
  const title = isDamage ? 'تسجيل تالف' : 'تسجيل مرتجع';

  if (result) {
    return (
      <div className="space-y-4 pt-4 text-center">
        <div className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full ${result.status === 'approved' ? 'bg-ok text-white' : 'bg-warn-soft text-warn'}`}><Icon name={result.status === 'approved' ? 'check' : 'clock'} size={32} /></div>
        <h1 className="text-xl font-bold">تم تسجيل {isDamage ? 'التالف' : 'المرتجع'} <span className="num">{result.number}</span></h1>
        <Badge tone={result.status === 'approved' ? 'ok' : 'warn'}>{RETURN_STATUS[result.status]}</Badge>
        <p className="text-sm text-muted">{result.status === 'pending' ? 'بانتظار اعتماد المشرف. لا تُرجع البضاعة للسيارة أو تدفع للعميل قبل الاعتماد.' : `صدر إشعار دائن ${result.credit_note_number ?? ''}`}</p>
        <div className="card mx-auto max-w-sm p-4 text-sm">
          <div className="flex justify-between"><span className="text-muted">العميل</span><span className="font-medium">{result.customer_name}</span></div>
          <div className="mt-1 flex justify-between"><span className="text-muted">القيمة</span><Money v={result.total} cur strong /></div>
          <div className="mt-1 flex justify-between"><span className="text-muted">الاسترداد</span><span>{REFUND_METHOD[result.refund_method]}</span></div>
        </div>
        <div className="flex flex-col gap-2">
          <Button size="lg" onClick={() => router.push(`/rep/customer/${id}`)}>العودة للعميل</Button>
          <Button size="lg" variant="secondary" onClick={() => router.push('/rep')}>خط السير</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Link href={`/rep/customer/${id}`} className="inline-flex items-center gap-1 text-sm text-muted"><Icon name="chevronRight" size={16} /> {customer.data.name}</Link>
      <h1 className="text-xl font-bold">{title}
        <span className="block text-sm font-normal text-muted">{isDamage ? 'بضاعة تالفة من السوق — تذهب لمستودع التوالف بعد الاعتماد. صورة لكل صنف إلزامية.' : 'بضاعة صالحة تعود للسيارة بعد الاعتماد.'}</span>
      </h1>
      {error && <ErrorBox message={error} />}

      <section className="card space-y-3 p-4">
        <Field label="الفاتورة الأصلية (اختياري)" hint="عند الربط تُحتسب القيمة بأسعار الفاتورة ويُتحقق من الكميات المباعة">
          <select className="input h-12" value={originalId} onChange={(e) => { setOriginal(e.target.value); setLines([blank()]); }}>
            <option value="">بدون ربط — بالسعر الحالي</option>
            {invoices.data?.map((i) => <option key={i.id} value={i.id}>{i.number} — {fmtDate(i.issued_at)} — {i.total} د.أ</option>)}
          </select>
        </Field>
        {originalId && original.loading && <div className="text-xs text-muted">جارٍ تحميل أصناف الفاتورة…</div>}
      </section>

      {lines.map((l, i) => {
        const p = byId[l.productId];
        return (
          <section key={l.key} className="card space-y-3 p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">الصنف <Num>{i + 1}</Num></span>
              {lines.length > 1 && <button type="button" onClick={() => setLines(lines.filter((_, j) => j !== i))} className="text-xs text-bad">حذف</button>}
            </div>
            <Combobox items={products.map((x) => ({ id: x.id, label: x.name, sub: x.sku }))} value={l.productId} ariaLabel="الصنف" placeholder="اختر الصنف"
              onChange={(pid) => { const np = byId[pid]; upd(i, { productId: pid, unitId: (np.units.find((u: any) => u.isBase) ?? np.units[0]).unitId }); }} />
            {p && (
              <div className="flex flex-wrap items-center gap-2">
                {p.units.map((u: any) => (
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
                {reasons.data![kind].map((r) => (
                  <button key={r} type="button" onClick={() => upd(i, { reasonCode: r })}
                    className={cx('h-10 rounded-full border px-3 text-sm', l.reasonCode === r ? (isDamage ? 'border-bad bg-bad-soft font-semibold text-bad' : 'border-brand-fg bg-brand-soft font-semibold text-brand-fg') : 'border-line-strong')}>
                    {REASON_LABEL[r] ?? r}
                  </button>
                ))}
              </div>
            </div>
            {isDamage && <PhotoField line={l} onChange={(url) => upd(i, { photoUrl: url })} onUploading={(b) => upd(i, { uploading: b })} />}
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
        إرسال {isDamage ? 'التالف' : 'المرتجع'} للاعتماد
      </Button>
      {!valid && <p className="text-center text-xs text-muted">أكمل الصنف والكمية والسبب{isDamage ? ' والصورة' : ''} لكل سطر</p>}
    </div>
  );
}

export default function RepReturnPage() {
  return <Suspense><ReturnForm /></Suspense>;
}
