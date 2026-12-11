'use client';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { MONEY_KIND } from '@/components/finance';
import { useToast } from '@/components/toast';
import { Badge, Button, Card, EmptyState, ErrorBox, Loading, Money, Num, PageHeader, TableWrap } from '@/components/ui';
import { errMsg, patch, qs } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { SOURCE_TYPE } from '@/lib/labels';

export default function MoneyAccountPage() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const st = useApi<any>(`/money-accounts/${id}/statement${qs({ from, to })}`);
  const a = st.data?.account;

  async function toggle() {
    try { await patch(`/money-accounts/${id}`, { isActive: !a.is_active }); st.reload(); } catch (e) { toast.error(errMsg(e)); }
  }

  return (
    <>
      <PageHeader back="/money" title={a ? a.name : 'الحساب'} subtitle={a && <>{MONEY_KIND[a.kind]}{a.bank_name ? ` · ${a.bank_name}` : ''}{a.iban && <> · <Num>{a.iban}</Num></>}</>}
        actions={a && <>
          <Button size="sm" variant="ghost" onClick={toggle}>{a.is_active ? 'إيقاف الحساب' : 'تفعيل الحساب'}</Button>
          <Button size="sm" variant="secondary" icon="print" onClick={() => window.print()}>طباعة</Button>
        </>} />
      {st.error && <ErrorBox message={st.error} retry={st.reload} />}
      {st.loading && !st.data ? <Loading /> : st.data && (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="card p-4"><div className="text-xs text-muted">الرصيد الحالي</div><div className="mt-1 text-2xl font-bold"><Money v={a.balance} cur signed /></div></div>
            <div className="card p-4"><div className="text-xs text-muted">الحالة</div><div className="mt-2">{a.is_active ? <Badge tone="ok" dot>فعّال</Badge> : <Badge>موقوف</Badge>}</div></div>
          </div>
          <Card title="الحركات" subtitle="الأحدث أولاً"
            actions={<div className="no-print flex flex-wrap items-center gap-2 text-xs">
              <label className="flex items-center gap-1">من <input type="date" className="input h-8 min-h-0 w-36 py-1" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
              <label className="flex items-center gap-1">إلى <input type="date" className="input h-8 min-h-0 w-36 py-1" value={to} onChange={(e) => setTo(e.target.value)} /></label>
            </div>} bodyClass="">
            {st.data.lines.length === 0 ? <EmptyState title="لا توجد حركات" icon="book" /> : (
              <TableWrap className="rounded-none border-0">
                <table className="tbl">
                  <thead><tr><th>التاريخ</th><th>القيد</th><th>البيان</th><th>النوع</th><th className="n">داخل</th><th className="n">خارج</th><th className="n">الرصيد</th></tr></thead>
                  <tbody>
                    {st.data.lines.map((l: any, i: number) => (
                      <tr key={i}>
                        <td className="whitespace-nowrap"><Num>{fmtDate(l.entry_date)}</Num></td>
                        <td className="text-muted"><Num>{l.entry_number}</Num></td>
                        <td className="min-w-[14rem]">{l.description}</td>
                        <td><Badge>{SOURCE_TYPE[l.source_type] ?? l.source_type}</Badge></td>
                        <td className="n text-ok">{Number(l.debit) ? <Money v={l.debit} /> : ''}</td>
                        <td className="n text-bad">{Number(l.credit) ? <Money v={l.credit} /> : ''}</td>
                        <td className="n font-medium"><Money v={l.running_balance} signed /></td>
                      </tr>
                    ))}
                    {from && <tr><td colSpan={6} className="text-muted">رصيد سابق</td><td className="n"><Money v={st.data.opening} signed /></td></tr>}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
