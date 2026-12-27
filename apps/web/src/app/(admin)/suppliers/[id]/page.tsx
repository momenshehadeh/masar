'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { SupplierModal, SupplierPayModal, SupplierRow } from '@/components/purchases';
import { Badge, Button, Card, EmptyState, ErrorBox, LinkButton, Loading, Money, Num, PageHeader, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtJOD, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { SOURCE_TYPE } from '@/lib/labels';
import { can } from '@/lib/roles';

function srcLink(t: string, id: string) {
  if (t === 'receipt' || t === 'purchase_return') return `/purchases/${id}`;
  return null;
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><div className="text-xs text-muted">{label}</div><div className="mt-0.5 text-sm font-medium">{children || '—'}</div></div>;
}

export default function SupplierDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [modal, setModal] = useState<'edit' | 'pay' | null>(null);
  const s = useApi<SupplierRow & { address: string | null; notes: string | null }>(`/suppliers/${id}`);
  const open = useApi<any[]>(`/suppliers/${id}/open`);
  const st = useApi<any>(`/suppliers/${id}/statement${qs({ from, to })}`);
  const sp = s.data;
  const today = todayISO();
  const reload = () => { s.reload(); open.reload(); st.reload(); };

  return (
    <>
      <PageHeader back="/suppliers" title={sp ? sp.name : 'المورد'} subtitle={sp && <Num>{sp.code}</Num>}
        actions={<>
          {can(user?.role, 'purchasesCreate') && <LinkButton href={`/purchases/new?supplier=${id}`} variant="primary" icon="plus" size="sm">استلام بضاعة</LinkButton>}
          {can(user?.role, 'supplierPay') && <Button size="sm" variant="secondary" icon="cash" onClick={() => setModal('pay')}>سند صرف</Button>}
          {can(user?.role, 'purchasesCreate') && <LinkButton href={`/purchases/return?supplier=${id}`} icon="return" size="sm">مرتجع</LinkButton>}
          {can(user?.role, 'suppliersEdit') && <Button size="sm" variant="ghost" icon="edit" onClick={() => setModal('edit')}>تعديل</Button>}
          <button className="no-print inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-xs" onClick={() => window.print()}>طباعة الكشف</button>
        </>} />
      {s.error && <ErrorBox message={s.error} />}
      {s.loading && !sp && <Loading rows={3} />}
      {sp && (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="card p-4">
              <div className="text-xs text-muted">المستحق للمورد</div>
              <div className="mt-1 text-2xl font-bold"><Money v={sp.balance} cur signed /></div>
            </div>
            <div className="card p-4">
              <div className="text-xs text-muted">فواتير غير مسددة</div>
              <div className="mt-1 text-2xl font-bold"><Num>{open.data?.length ?? '…'}</Num></div>
            </div>
            <div className="card p-4">
              <div className="text-xs text-muted">مدة السداد</div>
              <div className="mt-1 text-2xl font-bold"><Num>{sp.payment_terms_days}</Num> <span className="text-sm font-normal text-muted">يوم</span></div>
            </div>
          </div>

          <Card title="البيانات" className="no-print" bodyClass="grid grid-cols-2 gap-4 p-4 md:grid-cols-4">
            <Info label="الشخص المسؤول">{sp.contact_name}</Info>
            <Info label="الهاتف">{sp.phone && <a href={`tel:${sp.phone}`} className="num text-brand-fg">{sp.phone}</a>}</Info>
            <Info label="الرقم الضريبي">{sp.tax_number && <Num>{sp.tax_number}</Num>}</Info>
            <Info label="الحالة">{sp.is_active ? <Badge tone="ok" dot>فعّال</Badge> : <Badge>موقوف</Badge>}</Info>
            <Info label="العنوان">{sp.address}</Info>
            <Info label="ملاحظات">{sp.notes}</Info>
          </Card>

          {open.data && open.data.length > 0 && (
            <Card title="فواتير غير مسددة" subtitle="الدفعات تُطبّق على الأقدم أولاً" className="no-print" bodyClass="">
              <TableWrap className="rounded-none border-0">
                <table className="tbl">
                  <thead><tr><th>الفاتورة</th><th>التاريخ</th><th>الاستحقاق</th><th className="n">القيمة</th><th className="n">المسدد</th><th className="n">المتبقي</th></tr></thead>
                  <tbody>
                    {open.data.map((d, i) => {
                      const late = d.due_date && String(d.due_date).slice(0, 10) < today;
                      return (
                        <tr key={d.id ?? i}>
                          <td>{d.id ? <Link href={`/purchases/${d.id}`} className="num font-medium hover:text-brand-fg hover:underline">{d.number}</Link> : d.number}</td>
                          <td><Num>{fmtDate(d.date)}</Num></td>
                          <td>{d.due_date ? <span className={late ? 'font-semibold text-bad' : ''}><Num>{fmtDate(d.due_date)}</Num>{late && ' · متأخرة'}</span> : '—'}</td>
                          <td className="n"><Money v={d.total} /></td>
                          <td className="n text-muted"><Money v={d.paid} /></td>
                          <td className="n font-semibold"><Money v={d.outstanding} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableWrap>
            </Card>
          )}

          <Card title="كشف حساب المورد" subtitle={`${sp.name} — المستحق ${fmtJOD(sp.balance)}`}
            actions={<div className="no-print flex flex-wrap items-center gap-2 text-xs">
              <label className="flex items-center gap-1">من <input type="date" className="input h-8 min-h-0 w-36 py-1" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
              <label className="flex items-center gap-1">إلى <input type="date" className="input h-8 min-h-0 w-36 py-1" value={to} onChange={(e) => setTo(e.target.value)} /></label>
            </div>} bodyClass="">
            {st.error && <div className="p-4"><ErrorBox message={st.error} /></div>}
            {st.loading && !st.data ? <div className="p-4"><Loading /></div> : st.data && (
              st.data.lines.length === 0 && Number(st.data.opening) === 0 ? <EmptyState title="لا توجد حركات" icon="book" /> : (
                <TableWrap className="rounded-none border-0">
                  <table className="tbl">
                    <thead><tr><th>التاريخ</th><th>رقم القيد</th><th>البيان</th><th>النوع</th><th className="n">مدين (دفعنا)</th><th className="n">دائن (علينا)</th><th className="n">المستحق</th></tr></thead>
                    <tbody>
                      {from && <tr><td colSpan={6} className="text-muted">رصيد سابق</td><td className="n"><Money v={st.data.opening} signed /></td></tr>}
                      {st.data.lines.map((l: any, i: number) => {
                        const href = srcLink(l.source_type, l.source_id);
                        return (
                          <tr key={i}>
                            <td className="whitespace-nowrap"><Num>{fmtDate(l.entry_date)}</Num></td>
                            <td className="text-muted"><Num>{l.entry_number}</Num></td>
                            <td className="min-w-[14rem]">{href ? <Link className="hover:text-brand-fg hover:underline" href={href}>{l.description}</Link> : l.description}</td>
                            <td><Badge>{SOURCE_TYPE[l.source_type] ?? l.source_type}</Badge></td>
                            <td className="n">{Number(l.debit) ? <Money v={l.debit} /> : ''}</td>
                            <td className="n">{Number(l.credit) ? <Money v={l.credit} /> : ''}</td>
                            <td className="n font-medium"><Money v={l.running_balance} signed /></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </TableWrap>
              )
            )}
          </Card>
        </div>
      )}
      {modal === 'edit' && sp && <SupplierModal initial={sp} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
      {modal === 'pay' && <SupplierPayModal supplierId={id} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
    </>
  );
}
