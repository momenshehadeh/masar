'use client';
import { useState } from 'react';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Loading, Modal, Money, PageHeader, TableWrap, Tabs } from '@/components/ui';
import { errMsg, patch, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useProducts } from '@/lib/data';
import { fmtDate, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { promoLabel } from '@/lib/promotions';
import { can } from '@/lib/roles';

const STATE: Record<string, { label: string; tone: 'ok' | 'info' | 'neutral' | 'warn' }> = {
  active: { label: 'ساري', tone: 'ok' }, upcoming: { label: 'قادم', tone: 'info' }, ended: { label: 'منتهي', tone: 'neutral' }, stopped: { label: 'موقوف', tone: 'warn' },
};

function PromoModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const products = useProducts();
  const cats = useApi<Array<{ category: string }>>('/promotions/categories');
  const in30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const [f, setF] = useState({ name: '', kind: 'discount' as 'discount' | 'bonus', scope: 'product' as 'product' | 'category' | 'all', productId: '', category: '',
    minQty: '', discountPct: '', bonusProductId: '', bonusQty: '', startsOn: todayISO(), endsOn: in30, notes: '' });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const list = (products.data ?? []).filter((p) => p.is_active);
  const prod = list.find((p) => p.id === f.productId);
  const bonusProd = list.find((p) => p.id === (f.bonusProductId || f.productId));
  const needBonusProd = f.kind === 'bonus' && f.scope !== 'product';

  async function save() {
    setBusy(true);
    try {
      await post('/promotions', {
        name: f.name, kind: f.kind, productId: f.scope === 'product' ? f.productId || null : null, category: f.scope === 'category' ? f.category || null : null,
        minQty: f.minQty || 0, discountPct: f.kind === 'discount' ? f.discountPct : null,
        bonusProductId: f.kind === 'bonus' ? f.bonusProductId || null : null, bonusQty: f.kind === 'bonus' ? f.bonusQty : null,
        startsOn: f.startsOn, endsOn: f.endsOn, notes: f.notes || null,
      });
      onDone();
    } catch (e) { toast.error(errMsg(e)); setBusy(false); }
  }
  const ok = f.name.trim().length >= 2 && (f.scope !== 'product' || f.productId) && (f.scope !== 'category' || f.category)
    && (f.kind === 'discount' ? Number(f.discountPct) > 0 : Number(f.minQty) > 0 && Number(f.bonusQty) > 0 && (!needBonusProd || f.bonusProductId));

  return (
    <Modal open onClose={onClose} title="عرض جديد" wide
      footer={<><Button variant="secondary" onClick={onClose}>إلغاء</Button><Button loading={busy} disabled={!ok} onClick={save}>حفظ</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="اسم العرض" required className="sm:col-span-2"><input className="input" value={f.name} onChange={set('name')} placeholder="مثلاً: عرض الصيف على العصائر" /></Field>
        <Field label="نوع العرض">
          <select className="input" value={f.kind} onChange={set('kind')}><option value="discount">خصم نسبة</option><option value="bonus">بونص (بضاعة مجانية)</option></select>
        </Field>
        <Field label="ينطبق على">
          <select className="input" value={f.scope} onChange={set('scope')}><option value="product">صنف محدد</option><option value="category">فئة أصناف</option><option value="all">كل الأصناف</option></select>
        </Field>
        {f.scope === 'product' && (
          <Field label="الصنف" required className="sm:col-span-2">
            <select className="input" value={f.productId} onChange={set('productId')}><option value="">اختر…</option>{list.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}</select>
          </Field>
        )}
        {f.scope === 'category' && (
          <Field label="الفئة" required className="sm:col-span-2">
            <select className="input" value={f.category} onChange={set('category')}><option value="">اختر…</option>{cats.data?.map((c) => <option key={c.category} value={c.category}>{c.category}</option>)}</select>
          </Field>
        )}
        <Field label={f.kind === 'bonus' ? 'كل كمية (بالوحدة الأساسية)' : 'حد أدنى للكمية (اختياري)'} hint={prod ? `بالـ${prod.base_unit}، على سطر الفاتورة` : 'بالوحدة الأساسية، على سطر الفاتورة'} required={f.kind === 'bonus'}>
          <input className="input" dir="ltr" inputMode="decimal" value={f.minQty} onChange={set('minQty')} placeholder="0" />
        </Field>
        {f.kind === 'discount' ? (
          <Field label="نسبة الخصم %" required><input className="input" dir="ltr" inputMode="decimal" value={f.discountPct} onChange={set('discountPct')} /></Field>
        ) : (
          <Field label="كمية البونص" required hint={bonusProd ? `بالـ${bonusProd.base_unit}` : undefined}><input className="input" dir="ltr" inputMode="decimal" value={f.bonusQty} onChange={set('bonusQty')} /></Field>
        )}
        {f.kind === 'bonus' && (
          <Field label={needBonusProd ? 'صنف البونص' : 'صنف البونص (اختياري)'} required={needBonusProd} hint={needBonusProd ? undefined : 'إذا فاضي: نفس الصنف'} className="sm:col-span-2">
            <select className="input" value={f.bonusProductId} onChange={set('bonusProductId')}><option value="">{needBonusProd ? 'اختر…' : 'نفس الصنف'}</option>{list.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}</select>
          </Field>
        )}
        <Field label="من تاريخ"><input type="date" className="input" value={f.startsOn} onChange={set('startsOn')} /></Field>
        <Field label="إلى تاريخ"><input type="date" className="input" value={f.endsOn} onChange={set('endsOn')} /></Field>
        <Field label="ملاحظات" className="sm:col-span-2"><input className="input" value={f.notes} onChange={set('notes')} /></Field>
      </div>
      <p className="mt-4 text-xs text-muted">العرض بينطبق تلقائياً على فواتير المندوبين بتاريخه. إذا انطبق أكثر من خصم على نفس الصنف بيأخذ الأعلى، وبينضاف عليه خصم المندوب. البونص بيطلع من السيارة بحدود الموجود.</p>
    </Modal>
  );
}

export default function PromotionsPage() {
  const toast = useToast();
  const { user } = useAuth();
  const [tab, setTab] = useState<'active' | 'all'>('active');
  const [open, setOpen] = useState(false);
  const { data, error, loading, reload } = useApi<any[]>(`/promotions?status=${tab}`);
  const edit = can(user?.role, 'promotionsEdit');

  async function toggle(p: any) {
    try { await patch(`/promotions/${p.id}`, { isActive: !p.is_active }); reload(); } catch (e) { toast.error(errMsg(e)); }
  }

  return (
    <>
      <PageHeader title="العروض" subtitle="خصومات وبونص بتنطبق تلقائياً على فواتير المندوبين" actions={edit && <Button icon="plus" onClick={() => setOpen(true)}>عرض جديد</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'active', label: 'السارية والقادمة' }, { key: 'all', label: 'الكل' }]} />
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? (
        <Card><EmptyState title="لا توجد عروض" hint="مثلاً: خصم 10% على العصائر، أو كل 10 كراتين مياه عليها كرتونة مجاناً" icon="tag" action={edit && <Button icon="plus" onClick={() => setOpen(true)}>عرض جديد</Button>} /></Card>
      ) : (
        <TableWrap>
          <table className="tbl">
            <thead><tr><th>العرض</th><th>ينطبق على</th><th>الفترة</th><th>الحالة</th><th className="n">الفواتير</th><th className="n">تكلفة العرض</th><th /></tr></thead>
            <tbody>
              {data.map((p) => (
                <tr key={p.id}>
                  <td><div className="font-medium">{p.name}</div><div className="text-xs text-muted">{promoLabel(p, p.product_unit ?? '', p.bonus_product_name && p.bonus_product_id ? `${p.bonus_unit} ${p.bonus_product_name}` : '')}</div></td>
                  <td>{p.product_name ?? (p.category ? <>فئة {p.category}</> : 'كل الأصناف')}</td>
                  <td><span className="num text-xs">{fmtDate(p.starts_on)} ← {fmtDate(p.ends_on)}</span></td>
                  <td><Badge tone={STATE[p.state].tone}>{STATE[p.state].label}</Badge></td>
                  <td className="n"><span className="num">{p.invoices}</span></td>
                  <td className="n"><Money v={p.cost} /></td>
                  <td>{edit && p.state !== 'ended' && <Button size="sm" variant="ghost" onClick={() => toggle(p)}>{p.is_active ? 'إيقاف' : 'تفعيل'}</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      ))}
      <p className="mt-3 text-xs text-muted">تكلفة العرض = قيمة الخصم أو البونص اللي أعطيته للعملاء بسبب العرض.</p>
      {open && <PromoModal onClose={() => setOpen(false)} onDone={() => { setOpen(false); toast.success('تم حفظ العرض'); reload(); }} />}
    </>
  );
}
