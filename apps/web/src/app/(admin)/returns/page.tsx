'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge, Card, EmptyState, ErrorBox, Loading, Money, PageHeader, TableWrap, Tabs } from '@/components/ui';
import { qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDateTime } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { REFUND_METHOD, RETURN_KIND } from '@/lib/labels';
import { can } from '@/lib/roles';
import { DecideButtons } from './decide';

type S = 'pending' | 'approved' | 'rejected' | '';

function ReturnStatus({ s }: { s: string }) {
  return s === 'pending' ? <Badge tone="warn" dot>بانتظار الاعتماد</Badge> : s === 'approved' ? <Badge tone="ok" dot>معتمد</Badge> : <Badge tone="bad" dot>مرفوض</Badge>;
}

export default function ReturnsPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [status, setStatus] = useState<S>('pending');
  const [kind, setKind] = useState('');
  const pending = useApi<any[]>('/returns?status=pending');
  const { data, error, loading, reload } = useApi<any[]>(`/returns${qs({ status, kind })}`);
  const canDecide = can(user?.role, 'returnsDecide');
  const refresh = () => { reload(); pending.reload(); };

  return (
    <>
      <PageHeader title="المرتجعات والتوالف" subtitle="المرتجع يعود للسيارة، والتالف يذهب لمستودع التوالف — بعد الاعتماد فقط"
        actions={<select className="input w-40" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="النوع">
          <option value="">مرتجع وتالف</option><option value="return">مرتجعات فقط</option><option value="damage">توالف فقط</option>
        </select>} />
      <Tabs value={status} onChange={setStatus} tabs={[
        { key: 'pending', label: 'بانتظار الاعتماد', count: pending.data?.length },
        { key: 'approved', label: 'معتمدة' }, { key: 'rejected', label: 'مرفوضة' }, { key: '', label: 'الكل' },
      ]} />
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (data.length === 0 ? (
        <Card><EmptyState title={status === 'pending' ? 'لا توجد مستندات بانتظار الاعتماد' : 'لا توجد مستندات'} icon={status === 'pending' ? 'check' : 'return'} /></Card>
      ) : (
        <TableWrap tall>
          <table className="tbl">
            <thead><tr><th>الرقم</th><th>النوع</th><th>التاريخ</th><th>العميل</th><th>المندوب</th><th className="n">الأسطر</th><th className="n">القيمة</th><th>الاسترداد</th><th>الحالة</th>{status === 'pending' && canDecide && <th></th>}</tr></thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id} className="clickable" onClick={() => router.push(`/returns/${r.id}`)}>
                  <td><span className="num font-medium text-brand-fg">{r.number}</span>{r.credit_note_number && <div className="num text-xs text-muted">{r.credit_note_number}</div>}</td>
                  <td><Badge tone={r.kind === 'damage' ? 'bad' : 'info'}>{RETURN_KIND[r.kind]}</Badge></td>
                  <td><span className="num text-muted">{fmtDateTime(r.created_at)}</span></td>
                  <td className="font-medium">{r.customer_name}</td>
                  <td className="text-muted">{r.rep_name}</td>
                  <td className="n"><span className="num">{r.lines_count}</span></td>
                  <td className="n font-semibold"><Money v={r.total} /></td>
                  <td className="text-xs">{REFUND_METHOD[r.refund_method]}</td>
                  <td><ReturnStatus s={r.status} /></td>
                  {status === 'pending' && canDecide && (
                    <td onClick={(e) => e.stopPropagation()}><div className="flex gap-1"><DecideButtons size="sm" ret={r} onDone={refresh} /></div></td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </TableWrap>
      ))}
    </>
  );
}
