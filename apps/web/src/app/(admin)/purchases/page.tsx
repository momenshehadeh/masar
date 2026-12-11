'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Combobox } from '@/components/combobox';
import { useSuppliers } from '@/components/purchases';
import { Badge, Card, EmptyState, ErrorBox, LinkButton, Loading, Money, PageHeader, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { milliToStr, toMilli } from '@/lib/money';
import { can } from '@/lib/roles';

export default function PurchasesPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [from, setFrom] = useState(todayISO(-90));
  const [to, setTo] = useState(todayISO());
  const [supplierId, setSupplier] = useState('');
  const [type, setType] = useState('');
  const suppliers = useSuppliers();
  const { data, error, loading, reload } = useApi<any[]>(`/purchases${qs({ from, to, supplierId, type })}`);
  const today = todayISO();
  const sign = (d: any) => (d.type === 'purchase_return' ? -1n : 1n);
  const total = milliToStr((data ?? []).reduce((a, d) => a + sign(d) * toMilli(d.total), 0n));
  const outstanding = milliToStr((data ?? []).reduce((a, d) => a + toMilli(d.outstanding ?? 0), 0n));

  return (
    <>
      <PageHeader title="فواتير الشراء" subtitle="استلام البضاعة من الموردين ومرتجعاتها"
        actions={can(user?.role, 'purchasesCreate') && <>
          <LinkButton href="/purchases/return" icon="return">مرتجع مشتريات</LinkButton>
          <LinkButton href="/purchases/new" variant="primary" icon="plus">فاتورة شراء</LinkButton>
        </>} />
      <Card className="mb-4" bodyClass="grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs text-muted">من<input type="date" className="input mt-1" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-xs text-muted">إلى<input type="date" className="input mt-1" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <div className="text-xs text-muted">المورد
          <div className="mt-1 flex gap-1">
            <Combobox className="flex-1" items={(suppliers.data ?? []).map((s) => ({ id: s.id, label: s.name, sub: s.code }))} value={supplierId} onChange={setSupplier} placeholder="كل الموردين" ariaLabel="المورد" />
            {supplierId && <button className="rounded-lg px-2 text-muted hover:text-fg" onClick={() => setSupplier('')} aria-label="كل الموردين">×</button>}
          </div>
        </div>
        <label className="text-xs text-muted">النوع
          <select className="input mt-1" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">الكل</option><option value="receipt">فواتير الشراء</option><option value="purchase_return">المرتجعات</option>
          </select>
        </label>
      </Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? (
        <Card><EmptyState title="لا توجد مشتريات في هذه الفترة" icon="invoice"
          action={can(user?.role, 'purchasesCreate') && <LinkButton href="/purchases/new" variant="primary" icon="plus">فاتورة شراء</LinkButton>} /></Card>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="card p-3"><div className="text-xs text-muted">صافي المشتريات (مع الضريبة)</div><Money v={total} strong cur /></div>
            <div className="card p-3"><div className="text-xs text-muted">غير مسدد من هذه الفواتير</div><Money v={outstanding} strong cur className="text-warn" /></div>
          </div>
          <TableWrap tall>
            <table className="tbl">
              <thead><tr><th>الرقم</th><th>التاريخ</th><th>المورد</th><th>فاتورة المورد</th><th>المستودع</th><th className="n">قبل الضريبة</th><th className="n">الضريبة</th><th className="n">الإجمالي</th><th>السداد</th></tr></thead>
              <tbody>
                {data.map((d) => {
                  const ret = d.type === 'purchase_return';
                  const late = !ret && d.outstanding && toMilli(d.outstanding) > 0n && d.due_date && String(d.due_date).slice(0, 10) < today;
                  return (
                    <tr key={d.id} className="clickable" onClick={() => router.push(`/purchases/${d.id}`)}>
                      <td><span className="num font-medium">{d.number}</span>{ret && <Badge tone="accent" className="ms-2">مرتجع</Badge>}</td>
                      <td><span className="num text-muted">{fmtDate(d.doc_date)}</span></td>
                      <td className="font-medium">{d.supplier_name}</td>
                      <td><span className="num text-muted">{d.reference ?? '—'}</span></td>
                      <td className="text-muted">{d.warehouse_name}</td>
                      <td className="n"><Money v={ret ? `-${d.total_cost}` : d.total_cost} signed={ret} /></td>
                      <td className="n text-muted"><Money v={d.input_tax} /></td>
                      <td className="n font-semibold"><Money v={ret ? `-${d.total}` : d.total} signed={ret} /></td>
                      <td>
                        {ret || d.outstanding === null ? <span className="text-faint">—</span>
                          : toMilli(d.outstanding) === 0n ? <Badge tone="ok" dot>مسددة</Badge>
                          : late ? <Badge tone="bad">متأخرة · <Money v={d.outstanding} /></Badge>
                          : toMilli(d.paid) > 0n ? <Badge tone="warn">جزئي · <Money v={d.outstanding} /></Badge>
                          : <Badge tone="info">آجلة {d.due_date && <>حتى <span className="num">{fmtDate(d.due_date)}</span></>}</Badge>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot><tr><td colSpan={7}>الصافي ({data.length} مستند)</td><td className="n"><Money v={total} /></td><td /></tr></tfoot>
            </table>
          </TableWrap>
        </>
      ))}
    </>
  );
}
