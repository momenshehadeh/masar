'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useToast } from '@/components/toast';
import { Button, Card, ErrorBox, Field } from '@/components/ui';
import { errMsg, patch, post } from '@/lib/api';
import { usePriceLists, useRegions, useReps } from '@/lib/data';
import { DAYS } from '@/lib/labels';

export function CustomerForm({ initial }: { initial?: any }) {
  const router = useRouter();
  const toast = useToast();
  const regions = useRegions();
  const reps = useReps();
  const lists = usePriceLists();
  const [f, setF] = useState(() => ({
    code: initial?.code ?? '', name: initial?.name ?? '', ownerName: initial?.owner_name ?? '', phone: initial?.phone ?? '',
    taxNumber: initial?.tax_number ?? '', category: initial?.category ?? '', regionId: initial?.region_id ?? '', address: initial?.address ?? '',
    lat: initial?.lat ?? '', lng: initial?.lng ?? '', priceListId: initial?.price_list_id ?? '', creditLimit: initial?.credit_limit ?? '0',
    paymentTermsDays: String(initial?.payment_terms_days ?? 0), assignedRepId: initial?.assigned_rep_id ?? '',
    visitDays: (initial?.visit_days ?? []) as number[], isActive: initial?.is_active ?? true,
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  function locate() {
    navigator.geolocation?.getCurrentPosition(
      (p) => setF((x) => ({ ...x, lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) })),
      () => toast.error('تعذّر تحديد الموقع'),
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const num = (v: string) => (v === '' ? null : Number(v));
    const body = {
      code: f.code.trim(), name: f.name.trim(), ownerName: f.ownerName || null, phone: f.phone || null, taxNumber: f.taxNumber || null,
      category: f.category || null, regionId: f.regionId || null, address: f.address || null, lat: num(String(f.lat)), lng: num(String(f.lng)),
      priceListId: f.priceListId || null, creditLimit: f.creditLimit || '0', paymentTermsDays: Number(f.paymentTermsDays || 0),
      assignedRepId: f.assignedRepId || null, visitDays: [...f.visitDays].sort(), isActive: f.isActive,
    };
    if ((body.lat === null) !== (body.lng === null)) { setError('أدخل خط العرض وخط الطول معاً'); return; }
    setBusy(true);
    try {
      const r = initial ? await patch(`/customers/${initial.id}`, body) : await post('/customers', body);
      toast.success(initial ? 'تم حفظ التعديلات' : 'تم إنشاء العميل');
      router.push(`/customers/${r.id}`);
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      {error && <ErrorBox message={error} />}
      <Card title="بيانات العميل" bodyClass="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="رمز العميل" required><input className="input" dir="ltr" value={f.code} onChange={set('code')} required /></Field>
        <Field label="اسم المحل / العميل" required><input className="input" value={f.name} onChange={set('name')} required /></Field>
        <Field label="اسم المالك"><input className="input" value={f.ownerName} onChange={set('ownerName')} /></Field>
        <Field label="الهاتف"><input className="input" dir="ltr" inputMode="tel" value={f.phone} onChange={set('phone')} placeholder="07XXXXXXXX" /></Field>
        <Field label="الرقم الضريبي"><input className="input" dir="ltr" value={f.taxNumber} onChange={set('taxNumber')} /></Field>
        <Field label="التصنيف" hint="مثال: بقالة، سوبرماركت، مخبز"><input className="input" value={f.category} onChange={set('category')} /></Field>
        <Field label="المنطقة">
          <select className="input" value={f.regionId} onChange={set('regionId')}>
            <option value="">— بدون —</option>
            {regions.data?.map((r) => <option key={r.id} value={r.id}>{r.name} — {r.governorate}</option>)}
          </select>
        </Field>
        <Field label="العنوان" className="sm:col-span-2"><input className="input" value={f.address} onChange={set('address')} /></Field>
      </Card>

      <Card title="الموقع" subtitle="يُستخدم للتحقق من موقع المندوب عند إصدار المستندات وترتيب خط السير"
        actions={<Button type="button" variant="secondary" size="sm" icon="map" onClick={locate}>موقعي الحالي</Button>}
        bodyClass="grid gap-4 p-4 sm:grid-cols-2">
        <Field label="خط العرض (lat)"><input className="input" dir="ltr" inputMode="decimal" value={f.lat} onChange={set('lat')} placeholder="31.953900" /></Field>
        <Field label="خط الطول (lng)"><input className="input" dir="ltr" inputMode="decimal" value={f.lng} onChange={set('lng')} placeholder="35.910600" /></Field>
      </Card>

      <Card title="البيع والائتمان" bodyClass="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="المندوب المسؤول">
          <select className="input" value={f.assignedRepId} onChange={set('assignedRepId')}>
            <option value="">— غير مخصص —</option>
            {reps.data?.map((r) => <option key={r.id} value={r.id}>{r.full_name}</option>)}
          </select>
        </Field>
        <Field label="قائمة الأسعار" hint="فارغ = القائمة الافتراضية">
          <select className="input" value={f.priceListId} onChange={set('priceListId')}>
            <option value="">الافتراضية</option>
            {lists.data?.map((l) => <option key={l.id} value={l.id}>{l.name}{l.is_default ? ' (افتراضية)' : ''}</option>)}
          </select>
        </Field>
        <Field label="الحد الائتماني (د.أ)" hint="صفر = نقدي فقط"><input className="input" dir="ltr" inputMode="decimal" value={f.creditLimit} onChange={set('creditLimit')} /></Field>
        <Field label="مدة السداد (يوم)"><input className="input" type="number" min={0} value={f.paymentTermsDays} onChange={set('paymentTermsDays')} /></Field>
        <div className="sm:col-span-2 lg:col-span-4">
          <div className="mb-2 text-sm font-medium">أيام الزيارة</div>
          <div className="flex flex-wrap gap-2">
            {DAYS.map((d, i) => {
              const on = f.visitDays.includes(i);
              return (
                <label key={i} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${on ? 'border-brand-fg bg-brand-soft text-brand-fg' : 'border-line-strong'}`}>
                  <input type="checkbox" className="checkbox" checked={on}
                    onChange={() => setF({ ...f, visitDays: on ? f.visitDays.filter((x) => x !== i) : [...f.visitDays, i] })} />
                  {d}
                </label>
              );
            })}
          </div>
        </div>
        {initial && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} /> العميل فعّال
          </label>
        )}
      </Card>
      <div className="flex gap-2">
        <Button type="submit" loading={busy} icon="check">{initial ? 'حفظ التعديلات' : 'إنشاء العميل'}</Button>
        <Button type="button" variant="secondary" onClick={() => router.back()}>إلغاء</Button>
      </div>
    </form>
  );
}
