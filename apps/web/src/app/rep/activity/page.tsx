'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Card, EmptyState, ErrorBox, Loading, Money, Num, Tabs } from '@/components/ui';
import { qs } from '@/lib/api';
import { fmtTime, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { PAY_METHOD, PAYMENT_TYPE, RETURN_KIND, RETURN_STATUS } from '@/lib/labels';
import { milliToStr, toMilli } from '@/lib/money';

type T = 'invoices' | 'returns' | 'payments';

export default function RepActivityPage() {
  const [tab, setTab] = useState<T>('invoices');
  const [date, setDate] = useState(todayISO());
  const range = qs({ from: date, to: date });
  const inv = useApi<any[]>(`/invoices${range}`);
  const ret = useApi<any[]>(`/returns${range}`);
  const pay = useApi<any[]>(`/payments${range}`);
  const sum = (xs: any[] | undefined, k: string) => milliToStr((xs ?? []).reduce((a, x) => a + toMilli(x[k]), 0n));
  const cur = { invoices: inv, returns: ret, payments: pay }[tab];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">نشاطي</h1>
        <input type="date" className="input h-10 w-40" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} aria-label="التاريخ" />
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="card p-2.5"><div className="text-[0.7rem] text-muted">المبيعات</div><Money v={sum(inv.data, 'total')} strong /></div>
        <div className="card p-2.5"><div className="text-[0.7rem] text-muted">المرتجعات</div><Money v={sum(ret.data, 'total')} strong /></div>
        <div className="card p-2.5"><div className="text-[0.7rem] text-muted">التحصيل</div><Money v={sum(pay.data, 'amount')} strong /></div>
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[
        { key: 'invoices', label: 'الفواتير', count: inv.data?.length }, { key: 'returns', label: 'المرتجعات', count: ret.data?.length }, { key: 'payments', label: 'التحصيل', count: pay.data?.length },
      ]} />
      {cur.error && <ErrorBox message={cur.error} retry={cur.reload} />}
      {cur.loading && !cur.data ? <Loading rows={4} /> : cur.data?.length === 0 ? <Card><EmptyState title="لا يوجد شيء في هذا اليوم" icon="list" /></Card> : (
        <ul className="space-y-2">
          {tab === 'invoices' && inv.data?.map((i) => (
            <li key={i.id}><Link href={`/rep/invoice/${i.id}`} className="card flex items-center justify-between p-3.5">
              <div><div className="font-medium">{i.customer_name}</div><div className="text-xs text-muted"><Num>{i.number}</Num> · <Num>{fmtTime(i.issued_at)}</Num></div></div>
              <div className="text-left"><Money v={i.total} strong /><div><Badge tone={i.payment_type === 'cash' ? 'brand' : 'accent'}>{PAYMENT_TYPE[i.payment_type]}</Badge></div></div>
            </Link></li>
          ))}
          {tab === 'returns' && ret.data?.map((r) => (
            <li key={r.id} className="card flex items-center justify-between p-3.5">
              <div><div className="font-medium">{r.customer_name}</div><div className="text-xs text-muted">{RETURN_KIND[r.kind]} <Num>{r.number}</Num> · <Num>{fmtTime(r.created_at)}</Num></div></div>
              <div className="text-left"><Money v={r.total} strong /><div><Badge tone={r.status === 'approved' ? 'ok' : r.status === 'rejected' ? 'bad' : 'warn'}>{RETURN_STATUS[r.status]}</Badge></div></div>
            </li>
          ))}
          {tab === 'payments' && pay.data?.map((p) => (
            <li key={p.id} className="card flex items-center justify-between p-3.5">
              <div><div className="font-medium">{p.customer_name}</div><div className="text-xs text-muted"><Num>{p.number}</Num> · <Num>{fmtTime(p.received_at)}</Num></div></div>
              <div className="text-left"><Money v={p.amount} strong /><div><Badge tone="ok">{PAY_METHOD[p.method]}</Badge></div></div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
