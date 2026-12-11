'use client';
import { useState } from 'react';
import { MoneySelect } from '@/components/finance';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, EmptyState, ErrorBox, Field, Loading, Modal, Money, PageHeader, TableWrap } from '@/components/ui';
import { errMsg, fileUrl, post, qs, upload } from '@/lib/api';
import { useReps, useWarehouses } from '@/lib/data';
import { fmtDate, monthStartISO, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { compressImage } from '@/lib/image';
import { milliToStr, toMilli } from '@/lib/money';

interface Category { id: string; code: string; name: string }

function NewExpense({ categories, onClose, onDone }: { categories: Category[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const reps = useReps();
  const whs = useWarehouses();
  const vans = (whs.data ?? []).filter((w) => w.type === 'van' && w.is_active);
  const [f, setF] = useState({
    accountId: '', amount: '', taxAmount: '', from: 'money' as 'money' | 'rep', moneyAccountId: '', repId: '', warehouseId: '',
    payee: '', reference: '', notes: '', date: todayISO(), attachmentUrl: '', odometer: '',
  });
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try { setF((x) => ({ ...x, attachmentUrl: '' })); const url = await upload(await compressImage(file)); setF((x) => ({ ...x, attachmentUrl: url })); }
    catch (err) { toast.error(errMsg(err)); } finally { setUploading(false); }
  }

  async function save() {
    setBusy(true);
    try {
      const r = await post('/expenses', {
        accountId: f.accountId, amount: f.amount, taxAmount: f.taxAmount || undefined,
        moneyAccountId: f.from === 'money' ? f.moneyAccountId : undefined, repId: f.from === 'rep' ? f.repId : undefined,
        warehouseId: f.warehouseId || null, payee: f.payee || null, reference: f.reference || null, notes: f.notes || null,
        attachmentUrl: f.attachmentUrl || null, odometer: f.warehouseId && f.odometer ? Number(f.odometer) : null, date: f.date === todayISO() ? undefined : new Date(`${f.date}T09:00:00`).toISOString(),
      });
      toast.success(`تم تسجيل المصروف ${r.number}`);
      onDone();
    } catch (e) { toast.error(errMsg(e)); setBusy(false); }
  }

  const ready = f.accountId && f.amount && (f.from === 'money' ? f.moneyAccountId : f.repId) && !uploading;
  return (
    <Modal open onClose={onClose} title="مصروف جديد" wide
      footer={<><Button variant="secondary" onClick={onClose}>إلغاء</Button><Button loading={busy} disabled={!ready} onClick={save}>حفظ المصروف</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="التصنيف" required hint="لإضافة تصنيف جديد: أضف حساب مصروف في دليل الحسابات">
          <select className="input" value={f.accountId} onChange={set('accountId')}>
            <option value="">اختر…</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="التاريخ"><input className="input" type="date" max={todayISO()} value={f.date} onChange={set('date')} /></Field>
        <Field label="المبلغ قبل الضريبة (د.أ)" required><input className="input" dir="ltr" inputMode="decimal" value={f.amount} onChange={set('amount')} /></Field>
        <Field label="ضريبة المدخلات (د.أ)" hint="إن كانت على الفاتورة ضريبة قابلة للخصم"><input className="input" dir="ltr" inputMode="decimal" value={f.taxAmount} onChange={set('taxAmount')} placeholder="0.000" /></Field>
        <Field label="دُفع من" required>
          <select className="input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value as 'money' | 'rep' })}>
            <option value="money">صندوق أو بنك</option>
            <option value="rep">كاش مندوب (ينقص ما يسلّمه)</option>
          </select>
        </Field>
        {f.from === 'money'
          ? <MoneySelect label="الحساب" allowDefault={false} value={f.moneyAccountId} onChange={(v) => setF({ ...f, moneyAccountId: v })} />
          : (
            <Field label="المندوب" required>
              <select className="input" value={f.repId} onChange={set('repId')}>
                <option value="">اختر…</option>
                {reps.data?.map((r) => <option key={r.id} value={r.id}>{r.full_name}</option>)}
              </select>
            </Field>
          )}
        <Field label="السيارة" hint="لحساب تكلفة كل سيارة (وقود، صيانة)">
          <select className="input" value={f.warehouseId} onChange={set('warehouseId')}>
            <option value="">—</option>
            {vans.map((w) => <option key={w.id} value={w.id}>{w.name}{w.vehicle_plate ? ` (${w.vehicle_plate})` : ''}</option>)}
          </select>
        </Field>
        {f.warehouseId && <Field label="قراءة العدّاد (كم)" hint="لحساب الكيلومترات وتكلفة الكيلو"><input className="input" dir="ltr" inputMode="numeric" value={f.odometer} onChange={set('odometer')} /></Field>}
        <Field label="المدفوع له"><input className="input" value={f.payee} onChange={set('payee')} placeholder="مثلاً: محطة المناصير" /></Field>
        <Field label="رقم الفاتورة / الإيصال"><input className="input" dir="ltr" value={f.reference} onChange={set('reference')} /></Field>
        <Field label="صورة الفاتورة">
          <input className="input py-1.5" type="file" accept="image/*" capture="environment" onChange={onFile} />
          {uploading && <div className="mt-1 text-xs text-muted">جاري الرفع…</div>}
          {f.attachmentUrl && <a href={fileUrl(f.attachmentUrl)} target="_blank" rel="noopener" className="mt-1 block text-xs text-brand-fg">✓ تم الرفع، عرض الصورة</a>}
        </Field>
        <Field label="ملاحظات" className="sm:col-span-2"><input className="input" value={f.notes} onChange={set('notes')} /></Field>
      </div>
    </Modal>
  );
}

function VoidModal({ e, onClose, onDone }: { e: any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { await post(`/expenses/${e.id}/void`, { reason }); toast.success('تم إلغاء المصروف'); onDone(); }
    catch (err) { toast.error(errMsg(err)); setBusy(false); }
  }
  return (
    <Modal open onClose={onClose} title={`إلغاء المصروف ${e.number}`}
      footer={<><Button variant="secondary" onClick={onClose}>رجوع</Button><Button variant="danger" loading={busy} disabled={reason.trim().length < 3} onClick={save}>إلغاء المصروف</Button></>}>
      <div className="space-y-3 text-sm">
        <p>{e.category} · <Money v={e.total} cur strong /> · من {e.paid_from}</p>
        <Field label="سبب الإلغاء" required><input className="input" value={reason} onChange={(x) => setReason(x.target.value)} /></Field>
        <p className="text-xs text-muted">يُسجَّل قيد عكسي ويرجع المبلغ للحساب الذي دُفع منه. المصروف يبقى ظاهراً كملغى.</p>
      </div>
    </Modal>
  );
}

export default function ExpensesPage() {
  const [from, setFrom] = useState(monthStartISO());
  const [to, setTo] = useState(todayISO());
  const [accountId, setAccount] = useState('');
  const [modal, setModal] = useState<'new' | { void: any } | null>(null);
  const cats = useApi<Category[]>('/expense-categories');
  const summary = useApi<any[]>(`/expenses-summary${qs({ from, to })}`);
  const { data, error, loading, reload } = useApi<any[]>(`/expenses${qs({ from, to, accountId })}`);
  const posted = (data ?? []).filter((e) => e.status === 'posted');
  const total = milliToStr(posted.reduce((a, e) => a + toMilli(e.amount), 0n));
  const totalSum = milliToStr((summary.data ?? []).reduce((a, s) => a + toMilli(s.amount), 0n));
  const refresh = () => { reload(); summary.reload(); };

  return (
    <>
      <PageHeader title="المصاريف" subtitle="الوقود والصيانة والإيجار والرواتب وغيرها، مع صورة الفاتورة"
        actions={<Button icon="plus" onClick={() => setModal('new')} disabled={!cats.data}>مصروف جديد</Button>} />
      <Card className="mb-4" bodyClass="grid gap-3 p-3 sm:grid-cols-3">
        <label className="text-xs text-muted">من<input type="date" className="input mt-1" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-xs text-muted">إلى<input type="date" className="input mt-1" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="text-xs text-muted">التصنيف
          <select className="input mt-1" value={accountId} onChange={(e) => setAccount(e.target.value)}>
            <option value="">الكل</option>{cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      </Card>
      {summary.data && summary.data.length > 0 && (
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <div className="card p-3"><div className="text-xs text-muted">مجموع الفترة</div><Money v={totalSum} strong cur /></div>
          {summary.data.slice(0, 4).map((s) => (
            <button key={s.id} className={`card p-3 text-start ${accountId === s.id ? 'border-brand-fg' : ''}`} onClick={() => setAccount(accountId === s.id ? '' : s.id)}>
              <div className="text-xs text-muted">{s.name} ({s.count})</div><Money v={s.amount} strong />
            </button>
          ))}
        </div>
      )}
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? (
        <Card><EmptyState title="لا توجد مصاريف في هذه الفترة" icon="invoice" action={<Button icon="plus" onClick={() => setModal('new')}>مصروف جديد</Button>} /></Card>
      ) : (
        <TableWrap tall>
          <table className="tbl">
            <thead><tr><th>الرقم</th><th>التاريخ</th><th>التصنيف</th><th>المدفوع له</th><th>من</th><th>السيارة</th><th className="n">المبلغ</th><th className="n">الضريبة</th><th /></tr></thead>
            <tbody>
              {data.map((e) => {
                const isVoid = e.status === 'void';
                return (
                  <tr key={e.id} className={isVoid ? 'opacity-55' : ''}>
                    <td><span className="num font-medium">{e.number}</span>{isVoid && <Badge tone="bad" className="ms-2">ملغى</Badge>}</td>
                    <td><span className="num text-muted">{fmtDate(e.expense_date)}</span></td>
                    <td className="font-medium">{e.category}</td>
                    <td>{e.payee ?? '—'}{e.reference && <div className="num text-xs text-muted">{e.reference}</div>}{e.notes && <div className="text-xs text-muted">{e.notes}</div>}</td>
                    <td className="text-muted">{e.paid_from}</td>
                    <td className="text-muted">{e.warehouse_name ?? '—'}</td>
                    <td className={`n font-semibold ${isVoid ? 'line-through' : ''}`}><Money v={e.amount} /></td>
                    <td className="n text-muted">{Number(e.tax_amount) ? <Money v={e.tax_amount} /> : '—'}</td>
                    <td className="whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        {e.attachment_url && <a href={fileUrl(e.attachment_url)} target="_blank" rel="noopener" className="rounded px-2 py-1 text-xs text-brand-fg hover:bg-surface-3">الفاتورة</a>}
                        {!isVoid && <Button size="sm" variant="ghost" onClick={() => setModal({ void: e })}>إلغاء</Button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr><td colSpan={6}>المجموع (بدون الملغاة)</td><td className="n"><Money v={total} /></td><td colSpan={2} /></tr></tfoot>
          </table>
        </TableWrap>
      ))}
      {modal === 'new' && cats.data && <NewExpense categories={cats.data} onClose={() => setModal(null)} onDone={() => { setModal(null); refresh(); }} />}
      {modal && typeof modal === 'object' && <VoidModal e={modal.void} onClose={() => setModal(null)} onDone={() => { setModal(null); refresh(); }} />}
    </>
  );
}
