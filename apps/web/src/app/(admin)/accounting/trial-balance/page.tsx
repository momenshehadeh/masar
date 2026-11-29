'use client';
import { useState } from 'react';
import { DateRange } from '@/components/date-range';
import { Badge, Button, Card, ErrorBox, Loading, Money, PageHeader, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { todayISO } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { ACCOUNT_TYPE } from '@/lib/labels';

export default function TrialBalancePage() {
  const [range, setRange] = useState({ from: '', to: todayISO() });
  const { data, error, loading, reload } = useApi<any>(`/accounting/trial-balance${qs(range)}`);
  return (
    <>
      <PageHeader title="ميزان المراجعة" subtitle={range.from ? 'حركات الفترة المحددة' : 'كل الحركات حتى التاريخ'}
        actions={<>{data && (data.balanced ? <Badge tone="ok" dot>متوازن</Badge> : <Badge tone="bad" dot>غير متوازن</Badge>)}<Button variant="secondary" icon="print" size="sm" onClick={() => window.print()}>طباعة</Button></>} />
      <Card className="no-print mb-4" bodyClass="flex flex-wrap items-center gap-3 p-3">
        <DateRange from={range.from} to={range.to} onChange={(from, to) => setRange({ from, to })} />
        <Button size="sm" variant="ghost" onClick={() => setRange({ from: '', to: todayISO() })}>منذ البداية</Button>
      </Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading rows={10} /> : data && (
        <TableWrap tall>
          <table className="tbl">
            <thead>
              <tr><th rowSpan={2}>الرمز</th><th rowSpan={2}>الحساب</th><th rowSpan={2}>النوع</th><th colSpan={2} className="n !text-center">الحركة</th><th colSpan={2} className="n !text-center">الرصيد</th></tr>
              <tr><th className="n" style={{ top: '2.1rem' }}>مدين</th><th className="n" style={{ top: '2.1rem' }}>دائن</th><th className="n" style={{ top: '2.1rem' }}>مدين</th><th className="n" style={{ top: '2.1rem' }}>دائن</th></tr>
            </thead>
            <tbody>
              {data.rows.map((r: any) => (
                <tr key={r.id}>
                  <td><span className="num font-medium">{r.code}</span></td>
                  <td>{r.name}</td>
                  <td className="text-xs text-muted">{ACCOUNT_TYPE[r.type]}</td>
                  <td className="n"><Money v={r.debit} /></td>
                  <td className="n"><Money v={r.credit} /></td>
                  <td className="n font-medium">{Number(r.debit_balance) ? <Money v={r.debit_balance} /> : ''}</td>
                  <td className="n font-medium">{Number(r.credit_balance) ? <Money v={r.credit_balance} /> : ''}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td colSpan={3}>الإجمالي</td><td className="n"><Money v={data.totals.debit} /></td><td className="n"><Money v={data.totals.credit} /></td><td className="n"><Money v={data.totals.debit_balance} /></td><td className="n"><Money v={data.totals.credit_balance} /></td></tr>
            </tfoot>
          </table>
        </TableWrap>
      )}
    </>
  );
}
