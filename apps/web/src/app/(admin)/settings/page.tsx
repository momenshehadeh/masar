'use client';
import { useEffect, useMemo, useState } from 'react';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Loading, Modal, PageHeader, TableWrap, Tabs } from '@/components/ui';
import { errMsg, patch, post, put } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Settings, usePriceLists, useRegions, useSettings, useTaxCategories, useUsers, UserRow } from '@/lib/data';
import { fmtDecimal, fmtInt } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { EINV_STATUS, TAX_KIND } from '@/lib/labels';
import { can, Role, ROLE_LABEL } from '@/lib/roles';

/* ---------------- company ---------------- */
function Company() {
  const toast = useToast();
  const { data, error, loading, setData } = useSettings();
  const [f, setF] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) setF(data); }, [data]);
  if (error) return <ErrorBox message={error} />;
  if (loading || !f) return <Loading />;
  const set = (k: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  async function save() {
    setBusy(true);
    try {
      const r = await patch<Settings>('/settings', {
        name: f!.name, taxNumber: f!.tax_number || null, commercialReg: f!.commercial_reg || null, address: f!.address || null, phone: f!.phone || null,
        pricesIncludeTax: f!.prices_include_tax, geofenceM: Number(f!.geofence_m), enforceGeofence: f!.enforce_geofence, returnAutoApproveLimit: f!.return_auto_approve_limit || '0',
      });
      setData(r);
      toast.success('تم حفظ الإعدادات');
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-5">
      <Card title="بيانات الشركة" subtitle="تظهر على الفواتير الضريبية" bodyClass="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="اسم الشركة" required><input className="input" value={f.name} onChange={set('name')} /></Field>
        <Field label="الرقم الضريبي"><input className="input" dir="ltr" value={f.tax_number ?? ''} onChange={set('tax_number')} /></Field>
        <Field label="السجل التجاري"><input className="input" dir="ltr" value={f.commercial_reg ?? ''} onChange={set('commercial_reg')} /></Field>
        <Field label="العنوان" className="sm:col-span-2"><input className="input" value={f.address ?? ''} onChange={set('address')} /></Field>
        <Field label="الهاتف"><input className="input" dir="ltr" value={f.phone ?? ''} onChange={set('phone')} /></Field>
        <Field label="رمز الشركة (للدخول)"><input className="input" dir="ltr" value={f.code} disabled /></Field>
      </Card>
      <Card title="قواعد البيع" bodyClass="grid gap-5 p-4 sm:grid-cols-2">
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="checkbox mt-0.5" checked={f.prices_include_tax} onChange={(e) => setF({ ...f, prices_include_tax: e.target.checked })} />
          <span><span className="font-medium">الأسعار شاملة الضريبة</span><span className="block text-xs text-muted">عند التفعيل تُستخرج الضريبة من السعر بدل إضافتها عليه</span></span>
        </label>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="checkbox mt-0.5" checked={f.enforce_geofence} onChange={(e) => setF({ ...f, enforce_geofence: e.target.checked })} />
          <span><span className="font-medium">فرض التحقق من الموقع</span><span className="block text-xs text-muted">يمنع إصدار فاتورة أو مرتجع إذا كان المندوب بعيداً عن العميل أو الموقع مغلق</span></span>
        </label>
        <Field label="نطاق الموقع المسموح (متر)"><input className="input" type="number" min={1} value={f.geofence_m} onChange={set('geofence_m')} /></Field>
        <Field label="حد الاعتماد التلقائي للمرتجعات (د.أ)" hint="المرتجع الصالح بقيمة أقل أو تساوي هذا الحد يُعتمد تلقائياً. التوالف تحتاج اعتماداً دائماً. صفر = تعطيل.">
          <input className="input" dir="ltr" inputMode="decimal" value={f.return_auto_approve_limit} onChange={set('return_auto_approve_limit')} />
        </Field>
      </Card>
      <Button icon="check" loading={busy} onClick={save}>حفظ الإعدادات</Button>
    </div>
  );
}

/* ---------------- users ---------------- */
function Users() {
  const { user } = useAuth();
  const toast = useToast();
  const { data, error, loading, reload } = useUsers();
  const manage = can(user?.role, 'usersManage');
  const [edit, setEdit] = useState<UserRow | 'new' | null>(null);
  const [f, setF] = useState({ username: '', fullName: '', phone: '', password: '', role: 'rep' as Role, maxDiscountPct: '0', repType: 'van' });
  const [busy, setBusy] = useState(false);
  function open(u: UserRow | 'new') {
    setEdit(u);
    setF(u === 'new' ? { username: '', fullName: '', phone: '', password: '', role: 'rep', maxDiscountPct: '0', repType: 'van' }
      : { username: u.username, fullName: u.full_name, phone: u.phone ?? '', password: '', role: u.role as Role, maxDiscountPct: String(Number(u.max_discount_pct)), repType: u.rep_type ?? 'van' });
  }
  async function save() {
    setBusy(true);
    try {
      const base = { fullName: f.fullName, phone: f.phone || null, role: f.role, maxDiscountPct: Number(f.maxDiscountPct || 0), ...(f.role === 'rep' ? { repType: f.repType } : {}) };
      if (edit === 'new') await post('/users', { ...base, username: f.username, password: f.password });
      else if (edit) await patch(`/users/${edit.id}`, { ...base, ...(f.password ? { password: f.password } : {}) });
      toast.success('تم حفظ المستخدم');
      setEdit(null);
      reload();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }
  async function toggle(u: UserRow) {
    try { await patch(`/users/${u.id}`, { isActive: !u.is_active }); toast.success(u.is_active ? 'تم إيقاف المستخدم' : 'تم تفعيل المستخدم'); reload(); }
    catch (e) { toast.error(errMsg(e)); }
  }
  if (error) return <ErrorBox message={error} />;
  if (loading && !data) return <Loading />;
  return (
    <>
      <div className="mb-3 flex justify-end">{manage && <Button icon="plus" onClick={() => open('new')}>مستخدم جديد</Button>}</div>
      <TableWrap>
        <table className="tbl">
          <thead><tr><th>الاسم</th><th>اسم الدخول</th><th>الدور</th><th className="n">حد الخصم</th><th>السيارة</th><th>الحالة</th>{manage && <th></th>}</tr></thead>
          <tbody>
            {data?.map((u) => (
              <tr key={u.id}>
                <td className="font-medium">{u.full_name}{u.phone && <div className="num text-xs text-muted">{u.phone}</div>}</td>
                <td><span className="num">{u.username}</span></td>
                <td><Badge tone={u.role === 'owner' ? 'accent' : u.role === 'rep' ? 'brand' : 'neutral'}>{ROLE_LABEL[u.role as Role]}</Badge>{u.role === 'rep' && <div className="mt-1 text-xs text-muted">{u.rep_type === 'credit' ? 'مندوب ذمم (طلبيات آجلة)' : 'كاش فان'}</div>}</td>
                <td className="n">{Number(u.max_discount_pct) > 0 ? <span className="num">{fmtDecimal(u.max_discount_pct, 2, { trim: true })}%</span> : '—'}</td>
                <td className="text-muted">{u.van_name ?? '—'}</td>
                <td>{u.is_active ? <Badge tone="ok" dot>فعّال</Badge> : <Badge dot>موقوف</Badge>}</td>
                {manage && (
                  <td className="whitespace-nowrap text-left">
                    <Button size="sm" variant="ghost" icon="edit" onClick={() => open(u)}>تعديل</Button>
                    {u.id !== user?.id && <Button size="sm" variant="ghost" className={u.is_active ? 'text-bad' : 'text-ok'} onClick={() => toggle(u)}>{u.is_active ? 'إيقاف' : 'تفعيل'}</Button>}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit === 'new' ? 'مستخدم جديد' : 'تعديل المستخدم'}
        footer={<><Button variant="secondary" onClick={() => setEdit(null)}>إلغاء</Button><Button loading={busy} onClick={save} disabled={!f.fullName || (edit === 'new' && (!f.username || f.password.length < 8))}>حفظ</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="الاسم الكامل" required><input className="input" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
          <Field label="اسم الدخول" required hint="أحرف إنجليزية وأرقام"><input className="input" dir="ltr" value={f.username} disabled={edit !== 'new'} onChange={(e) => setF({ ...f, username: e.target.value })} autoCapitalize="none" /></Field>
          <Field label="الدور">
            <select className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>
              {(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
          </Field>
          {f.role === 'rep' && (
            <Field label="نوع المندوب" hint={f.repType === 'credit' ? 'بدون سيارة: بياخذ طلبيات آجلة بتتجهّز من المستودع، وبيحصّل' : 'بيبيع من سيارته كاش أو آجل'}>
              <select className="input" value={f.repType} onChange={(e) => setF({ ...f, repType: e.target.value })}>
                <option value="van">كاش فان</option><option value="credit">مندوب ذمم</option>
              </select>
            </Field>
          )}
          <Field label="الهاتف"><input className="input" dir="ltr" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="أقصى خصم مسموح %" hint="للمندوبين عند إصدار الفاتورة"><input className="input" type="number" min={0} max={100} step="0.5" value={f.maxDiscountPct} onChange={(e) => setF({ ...f, maxDiscountPct: e.target.value })} /></Field>
          <Field label={edit === 'new' ? 'كلمة المرور' : 'كلمة مرور جديدة'} required={edit === 'new'} hint={edit === 'new' ? '8 أحرف على الأقل' : 'اتركها فارغة للإبقاء على الحالية'}>
            <input className="input" dir="ltr" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" />
          </Field>
        </div>
      </Modal>
    </>
  );
}

/* ---------------- tax categories ---------------- */
function TaxCats() {
  const { user } = useAuth();
  const toast = useToast();
  const { data, error, loading, reload } = useTaxCategories();
  const editable = can(user?.role, 'taxEdit');
  const [edit, setEdit] = useState<any | 'new' | null>(null);
  const [f, setF] = useState({ code: '', name: '', kind: 'standard', rate: '16' });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      if (edit === 'new') await post('/tax-categories', f); else await patch(`/tax-categories/${edit.id}`, { name: f.name, kind: f.kind, rate: f.rate });
      toast.success('تم الحفظ'); setEdit(null); reload();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }
  if (error) return <ErrorBox message={error} />;
  if (loading && !data) return <Loading />;
  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm text-muted">تعديل النسبة يسري على الفواتير الجديدة فقط؛ الفواتير السابقة تحتفظ بنسبتها.</p>
        {editable && <Button icon="plus" onClick={() => { setEdit('new'); setF({ code: '', name: '', kind: 'standard', rate: '16' }); }}>فئة جديدة</Button>}
      </div>
      <TableWrap>
        <table className="tbl">
          <thead><tr><th>الرمز</th><th>الاسم</th><th>النوع</th><th className="n">النسبة</th>{editable && <th></th>}</tr></thead>
          <tbody>
            {data?.map((t) => (
              <tr key={t.id}>
                <td><span className="num font-medium">{t.code}</span></td><td>{t.name}</td><td className="text-muted">{TAX_KIND[t.kind]}</td>
                <td className="n"><span className="num">{fmtDecimal(t.rate, 3, { trim: true })}%</span></td>
                {editable && <td className="text-left"><Button size="sm" variant="ghost" icon="edit" onClick={() => { setEdit(t); setF({ code: t.code, name: t.name, kind: t.kind, rate: t.rate }); }}>تعديل</Button></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit === 'new' ? 'فئة ضريبية جديدة' : 'تعديل الفئة الضريبية'}
        footer={<><Button variant="secondary" onClick={() => setEdit(null)}>إلغاء</Button><Button loading={busy} onClick={save}>حفظ</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="الرمز" required><input className="input" dir="ltr" value={f.code} disabled={edit !== 'new'} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
          <Field label="الاسم" required><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="النوع"><select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(TAX_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="النسبة %"><input className="input" dir="ltr" inputMode="decimal" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} /></Field>
        </div>
      </Modal>
    </>
  );
}

/* ---------------- price lists ---------------- */
function PriceLists() {
  const { user } = useAuth();
  const toast = useToast();
  const { data, error, loading, reload } = usePriceLists();
  const [name, setName] = useState('');
  const [def, setDef] = useState(false);
  const [busy, setBusy] = useState(false);
  async function add() {
    setBusy(true);
    try { await post('/price-lists', { name, isDefault: def }); toast.success('تمت إضافة القائمة'); setName(''); setDef(false); reload(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }
  if (error) return <ErrorBox message={error} />;
  if (loading && !data) return <Loading />;
  return (
    <div className="space-y-4">
      <TableWrap>
        <table className="tbl">
          <thead><tr><th>القائمة</th><th className="n">عدد الأسعار</th><th></th></tr></thead>
          <tbody>{data?.map((l) => <tr key={l.id}><td className="font-medium">{l.name}</td><td className="n"><span className="num">{fmtInt(l.items)}</span></td><td>{l.is_default && <Badge tone="brand">افتراضية</Badge>}</td></tr>)}</tbody>
        </table>
      </TableWrap>
      {can(user?.role, 'priceListsCreate') && (
        <Card title="قائمة أسعار جديدة" bodyClass="flex flex-wrap items-end gap-3 p-4">
          <Field label="الاسم" className="min-w-[14rem] flex-1"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="أسعار السوبرماركت" /></Field>
          <label className="flex h-10 items-center gap-2 text-sm"><input type="checkbox" className="checkbox" checked={def} onChange={(e) => setDef(e.target.checked)} /> افتراضية</label>
          <Button icon="plus" loading={busy} disabled={!name} onClick={add}>إضافة</Button>
          <p className="w-full text-xs text-muted">تُحدد الأسعار لكل صنف من صفحة الصنف.</p>
        </Card>
      )}
    </div>
  );
}

/* ---------------- regions ---------------- */
function Regions() {
  const { user } = useAuth();
  const toast = useToast();
  const { data, error, loading, reload } = useRegions();
  const [f, setF] = useState({ name: '', governorate: 'عمّان' });
  const [busy, setBusy] = useState(false);
  async function add() {
    setBusy(true);
    try { await post('/regions', f); toast.success('تمت إضافة المنطقة'); setF({ ...f, name: '' }); reload(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }
  if (error) return <ErrorBox message={error} />;
  if (loading && !data) return <Loading />;
  return (
    <div className="space-y-4">
      {data?.length === 0 ? <Card><EmptyState title="لا توجد مناطق" icon="map" /></Card> : (
        <TableWrap>
          <table className="tbl"><thead><tr><th>المنطقة</th><th>المحافظة</th></tr></thead>
            <tbody>{data?.map((r) => <tr key={r.id}><td className="font-medium">{r.name}</td><td className="text-muted">{r.governorate}</td></tr>)}</tbody>
          </table>
        </TableWrap>
      )}
      {can(user?.role, 'regionsCreate') && (
        <Card title="منطقة جديدة" bodyClass="flex flex-wrap items-end gap-3 p-4">
          <Field label="اسم المنطقة" className="min-w-[12rem] flex-1"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="خلدا" /></Field>
          <Field label="المحافظة" className="w-48">
            <select className="input" value={f.governorate} onChange={(e) => setF({ ...f, governorate: e.target.value })}>
              {['عمّان', 'إربد', 'الزرقاء', 'البلقاء', 'مادبا', 'المفرق', 'جرش', 'عجلون', 'الكرك', 'الطفيلة', 'معان', 'العقبة'].map((g) => <option key={g}>{g}</option>)}
            </select>
          </Field>
          <Button icon="plus" loading={busy} disabled={!f.name} onClick={add}>إضافة</Button>
        </Card>
      )}
    </div>
  );
}

/* ---------------- e-invoice ---------------- */
function EInvoice() {
  const toast = useToast();
  const { data, error, loading, reload } = useApi<any>('/einvoice/status');
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try { const r = await post('/einvoice/process'); toast.success(`تم الإرسال: ${r.sent} مقبول، ${r.failed} فشل`); reload(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }
  const counts: any[] = Array.isArray(data?.counts) ? data.counts : [];
  const get = (kind: string, status: string) => counts.find((c) => c.kind === kind && c.status === status)?.count ?? 0;
  return (
    <div className="space-y-4">
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading rows={3} /> : data && (
        <>
          <Card title="نظام الفوترة الوطني" subtitle={<>المزوّد: <span className="num">{data.provider}</span>{data.provider === 'mock' && ' (تجريبي — لا يتصل بأي جهة)'}{data.provider === 'off' && ' (موقوف)'}{data.provider === 'jofotara' && ' (جوفوترة الحقيقي)'}</>}
            actions={<Button icon="refresh" loading={busy} onClick={run}>معالجة الطابور الآن</Button>} bodyClass="p-0">
            <table className="tbl">
              <thead><tr><th>المستند</th>{['pending', 'accepted', 'failed'].map((s) => <th key={s} className="n">{EINV_STATUS[s]}</th>)}</tr></thead>
              <tbody>
                {[['invoice', 'الفواتير'], ['credit_note', 'الإشعارات الدائنة']].map(([k, l]) => (
                  <tr key={k}>
                    <td className="font-medium">{l}</td>
                    <td className="n"><span className="num text-warn">{fmtInt(get(k, 'pending'))}</span></td>
                    <td className="n"><span className="num text-ok">{fmtInt(get(k, 'accepted'))}</span></td>
                    <td className="n"><span className={`num ${Number(get(k, 'failed')) > 0 ? 'font-semibold text-bad' : ''}`}>{fmtInt(get(k, 'failed'))}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          {data.failures?.length > 0 && (
            <Card title="مستندات فشل إرسالها" subtitle="السبب كما رجع من نظام الفوترة" bodyClass="p-0">
              <TableWrap>
                <table className="tbl">
                  <thead><tr><th>المستند</th><th>المحاولات</th><th>السبب</th></tr></thead>
                  <tbody>
                    {data.failures.map((f: any) => (
                      <tr key={f.id}>
                        <td><span className="num font-medium">{f.number}</span> <span className="text-xs text-muted">{f.kind === 'invoice' ? 'فاتورة' : 'إشعار دائن'}</span></td>
                        <td className="num">{f.attempts}</td>
                        <td className="max-w-[32rem] whitespace-normal text-xs text-bad">{f.error}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            </Card>
          )}
          <p className="text-xs text-muted">يرسل النظام المستندات المعلّقة تلقائياً كل فترة، ويعيد محاولة الفاشلة حتى 10 مرات. الفاتورة الملغاة قبل إرسالها ما بتنبعت.</p>
          <JoFotaraSettings onSaved={reload} />
        </>
      )}
    </div>
  );
}

const FAMILY: Record<string, string> = { general: 'مبيعات عامة (مسجّل بضريبة المبيعات)', income: 'دخل (غير مسجّل بضريبة المبيعات)', special: 'مبيعات خاصة' };
const CITIES: Record<string, string> = {
  'JO-AM': 'عمّان', 'JO-IR': 'إربد', 'JO-AZ': 'الزرقاء', 'JO-BA': 'البلقاء', 'JO-MA': 'المفرق', 'JO-JA': 'جرش', 'JO-AJ': 'عجلون',
  'JO-MD': 'مادبا', 'JO-KA': 'الكرك', 'JO-AT': 'الطفيلة', 'JO-MN': 'معان', 'JO-AQ': 'العقبة',
};

function JoFotaraSettings({ onSaved }: { onSaved: () => void }) {
  const toast = useToast();
  const { user } = useAuth();
  const { data, error, reload } = useApi<any>('/einvoice/settings');
  const [f, setF] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (data) setF({ provider: data.provider, clientId: data.clientId ?? '', secretKey: '', incomeSource: data.incomeSource ?? '', invoiceFamily: data.invoiceFamily, cityCode: data.cityCode }); }, [data]);
  const owner = can(user?.role, 'einvoiceSettings');
  if (error) return <ErrorBox message={error} />;
  if (!data || !f) return <Loading rows={3} />;
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (f.provider === 'jofotara' && data.provider !== 'jofotara' &&
      !window.confirm('بعد التفعيل، كل فاتورة بتنبعت لدائرة الضريبة وبتصير سجل ضريبي حقيقي (ما في بيئة تجريبية). متأكد؟')) return;
    setBusy(true);
    try {
      await put('/einvoice/settings', { ...f, secretKey: f.secretKey || undefined, clientId: f.clientId || null, incomeSource: f.incomeSource || null });
      toast.success('تم حفظ إعدادات الربط'); reload(); onSaved();
    } catch (e2) { setErr(errMsg(e2)); } finally { setBusy(false); }
  }
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Card title="الربط مع جوفوترة (JoFotara)" subtitle="بيانات الربط من بوابة الفوترة الوطنية ← ربط الأجهزة. المالك بس بقدر يغيّرها.">
      <form onSubmit={save} className="space-y-4 p-4">
        {err && <ErrorBox message={err} />}
        <div className="rounded-lg bg-surface-2 p-3 text-xs leading-6 text-muted">
          <b className="text-fg">كيف تجيب بيانات الربط:</b> ادخل على بوابة نظام الفوترة الوطني (portal.jofotara.gov.jo) بحساب الشركة،
          اعمل <b>مستخدم فرعي</b> وادخل فيه، بعدين من قائمة <b>«ربط الأجهزة»</b> اضغط إنشاء ربط جديد. بيطلعلك
          <b> Client ID</b> و <b>Secret Key</b> و <b>تسلسل مصدر الدخل</b>. انسخهم هون.
          اسم الشركة والرقم الضريبي لازم يطابقوا سجل الضريبة: <b>{data.sellerName}</b> / <span className="num">{data.sellerTaxNumber || 'غير مدخل'}</span>.
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="طريقة الإرسال">
            <select className="input" value={f.provider} onChange={set('provider')} disabled={!owner}>
              <option value="mock">تجريبي (ما بيتصل بأي جهة)</option>
              <option value="jofotara">جوفوترة الحقيقي</option>
              <option value="off">موقوف (الفواتير بتستنى)</option>
            </select>
          </Field>
          <Field label="Client ID"><input className="input" dir="ltr" value={f.clientId} onChange={set('clientId')} disabled={!owner} autoComplete="off" /></Field>
          <Field label="Secret Key" hint={data.hasSecret ? 'محفوظ ومشفّر. اكتب جديد بس إذا بدك تغيّره' : undefined}>
            <input className="input" dir="ltr" type="password" value={f.secretKey} onChange={set('secretKey')} disabled={!owner} autoComplete="new-password" placeholder={data.hasSecret ? '••••••••' : ''} />
          </Field>
          <Field label="تسلسل مصدر الدخل"><input className="input num" dir="ltr" value={f.incomeSource} onChange={set('incomeSource')} disabled={!owner} /></Field>
          <Field label="نوع الفواتير">
            <select className="input" value={f.invoiceFamily} onChange={set('invoiceFamily')} disabled={!owner}>
              {Object.entries(FAMILY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="المحافظة">
            <select className="input" value={f.cityCode} onChange={set('cityCode')} disabled={!owner}>
              {Object.entries(CITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        </div>
        <div className="flex items-center justify-between text-xs text-muted">
          <span>عدّاد الفواتير (ICV) الجاي: <span className="num">{data.nextIcv}</span></span>
          {owner && <Button type="submit" loading={busy} icon="check">حفظ</Button>}
        </div>
      </form>
    </Card>
  );
}

type Tab = 'company' | 'users' | 'tax' | 'prices' | 'regions' | 'einvoice';

export default function SettingsPage() {
  const { user } = useAuth();
  const r = user?.role;
  const tabs = useMemo(() => {
    const t: Array<{ key: Tab; label: string }> = [];
    if (can(r, 'settingsManage')) t.push({ key: 'company', label: 'الشركة' });
    if (can(r, 'usersList')) t.push({ key: 'users', label: 'المستخدمون' });
    t.push({ key: 'tax', label: 'الفئات الضريبية' }, { key: 'prices', label: 'قوائم الأسعار' }, { key: 'regions', label: 'المناطق' });
    if (can(r, 'einvoice')) t.push({ key: 'einvoice', label: 'الفوترة الإلكترونية' });
    return t;
  }, [r]);
  const [tab, setTab] = useState<Tab>(tabs[0].key);
  return (
    <>
      <PageHeader title="الإعدادات" />
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'company' && <Company />}
      {tab === 'users' && <Users />}
      {tab === 'tax' && <TaxCats />}
      {tab === 'prices' && <PriceLists />}
      {tab === 'regions' && <Regions />}
      {tab === 'einvoice' && <EInvoice />}
    </>
  );
}
