'use client';
import { useState } from 'react';
import { DateRange } from '@/components/date-range';
import { Badge, Card, EmptyState, ErrorBox, LinkButton, Loading, Money, PageHeader } from '@/components/ui';
import { qs } from '@/lib/api';
import { fmtDateTime, todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { SOURCE_TYPE } from '@/lib/labels';

export default function JournalPage() {
  const [range, setRange] = useState({ from: todayISO(-6), to: todayISO() });
  const [sourceType, setSource] = useState('');
  const [accountId, setAccount] = useState('');
  const accounts = useApi<any[]>('/accounting/accounts');
  const { data, error, loading, reload } = useApi<any[]>(`/accounting/journal${qs({ ...range, sourceType, accountId })}`);
  return (
    <>
      <PageHeader title="القيود اليومية" subtitle="آخر 500 قيد مطابق" actions={<LinkButton href="/accounting/journal/new" variant="primary" icon="plus">قيد يدوي</LinkButton>} />
      <Card className="mb-4" bodyClass="flex flex-wrap items-center gap-3 p-3">
        <DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
        <select className="input h-8 min-h-0 w-40 py-1 text-xs" value={sourceType} onChange={(e) => setSource(e.target.value)} aria-label="المصدر">
          <option value="">كل المصادر</option>{Object.entries(SOURCE_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="input h-8 min-h-0 w-52 py-1 text-xs" value={accountId} onChange={(e) => setAccount(e.target.value)} aria-label="الحساب">
          <option value="">كل الحسابات</option>{accounts.data?.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
        </select>
      </Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? <Card><EmptyState title="لا توجد قيود" icon="book" /></Card> : (
        <div className="space-y-3">
          {data.map((e) => (
            <Card key={e.id} bodyClass="p-0">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="num font-semibold">{e.number}</span>
                  <Badge tone={e.source_type === 'manual' ? 'accent' : 'neutral'}>{SOURCE_TYPE[e.source_type] ?? e.source_type}</Badge>
                  <span className="text-fg">{e.description}</span>
                </div>
                <div className="text-xs text-muted"><span className="num">{fmtDateTime(e.entry_date)}</span>{e.created_by_name && ` · ${e.created_by_name}`}</div>
              </div>
              <table className="tbl">
                <tbody>
                  {e.lines.map((l: any, i: number) => (
                    <tr key={i}>
                      <td className={Number(l.credit) > 0 ? 'ps-10 text-muted' : ''}>{l.account}</td>
                      <td className="n w-36">{Number(l.debit) > 0 ? <Money v={l.debit} /> : ''}</td>
                      <td className="n w-36">{Number(l.credit) > 0 ? <Money v={l.credit} /> : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          ))}
        </div>
      ))}
    </>
  );
}
