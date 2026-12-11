'use client';
import Link from 'next/link';
import { useState } from 'react';
import { MONEY_KIND, MoneyAccountModal, MoneyAccountRow, TransferModal } from '@/components/finance';
import { Badge, Button, Card, EmptyState, ErrorBox, Loading, Money, PageHeader, TableWrap } from '@/components/ui';
import { fmtDateTime } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { milliToStr, toMilli } from '@/lib/money';

export default function MoneyPage() {
  const [modal, setModal] = useState<'add' | 'transfer' | null>(null);
  const accounts = useApi<MoneyAccountRow[]>('/money-accounts?all=true');
  const transfers = useApi<any[]>('/money-transfers');
  const sum = (k: 'cash' | 'bank') => milliToStr((accounts.data ?? []).filter((a) => a.kind === k).reduce((s, a) => s + toMilli(a.balance), 0n));
  const reload = () => { accounts.reload(); transfers.reload(); };

  return (
    <>
      <PageHeader title="الصناديق والبنوك" subtitle="أرصدة النقد والحسابات البنكية، والتحويل بينها"
        actions={<>
          <Button variant="secondary" icon="plus" onClick={() => setModal('add')}>حساب جديد</Button>
          <Button icon="refresh" onClick={() => setModal('transfer')}>تحويل / إيداع</Button>
        </>} />
      {accounts.error && <ErrorBox message={accounts.error} retry={accounts.reload} />}
      {accounts.loading && !accounts.data ? <Loading /> : accounts.data && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="card p-3"><div className="text-xs text-muted">مجموع النقد في الصناديق</div><Money v={sum('cash')} strong cur /></div>
            <div className="card p-3"><div className="text-xs text-muted">مجموع أرصدة البنوك</div><Money v={sum('bank')} strong cur /></div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {accounts.data.map((a) => (
              <Link key={a.id} href={`/money/${a.id}`} className={`card block p-4 transition hover:border-brand-fg ${a.is_active ? '' : 'opacity-60'}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold">{a.name}</div>
                  <Badge tone={a.kind === 'bank' ? 'info' : 'ok'}>{MONEY_KIND[a.kind]}</Badge>
                </div>
                <div className="mt-1 text-xs text-muted">{[a.bank_name, a.account_no, `حساب ${a.gl_code}`].filter(Boolean).join(' · ')}</div>
                <div className="mt-3 text-2xl font-bold"><Money v={a.balance} cur signed /></div>
                {!a.is_active && <div className="mt-1 text-xs text-warn">موقوف</div>}
              </Link>
            ))}
          </div>
          <Card title="آخر التحويلات" bodyClass="">
            {transfers.data && transfers.data.length === 0 ? <EmptyState title="لا توجد تحويلات" icon="refresh" /> : (
              <TableWrap className="rounded-none border-0">
                <table className="tbl">
                  <thead><tr><th>الرقم</th><th>التاريخ</th><th>من</th><th>إلى</th><th>المرجع</th><th>بواسطة</th><th className="n">المبلغ</th></tr></thead>
                  <tbody>
                    {transfers.data?.map((t) => (
                      <tr key={t.id}>
                        <td><span className="num font-medium">{t.number}</span></td>
                        <td><span className="num text-muted">{fmtDateTime(t.transfer_date)}</span></td>
                        <td>{t.from_name}</td><td>{t.to_name}</td>
                        <td><span className="num text-muted">{t.reference ?? '—'}</span></td>
                        <td className="text-muted">{t.created_by_name}</td>
                        <td className="n font-semibold"><Money v={t.amount} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </Card>
        </div>
      )}
      {modal === 'add' && <MoneyAccountModal onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
      {modal === 'transfer' && <TransferModal onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
    </>
  );
}
