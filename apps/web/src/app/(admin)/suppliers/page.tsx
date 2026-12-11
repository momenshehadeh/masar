'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { SupplierModal, SupplierRow } from '@/components/purchases';
import { Badge, Button, Card, EmptyState, ErrorBox, Loading, Money, PageHeader, SearchInput, TableWrap } from '@/components/ui';
import { qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate } from '@/lib/format';
import { useApi, useDebounced } from '@/lib/hooks';
import { milliToStr, toMilli } from '@/lib/money';
import { can } from '@/lib/roles';

export default function SuppliersPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const s = useDebounced(search);
  const { data, error, loading, reload } = useApi<SupplierRow[]>(`/suppliers${qs({ search: s })}`);
  const total = milliToStr((data ?? []).reduce((a, r) => a + toMilli(r.balance), 0n));

  return (
    <>
      <PageHeader title="الموردون" subtitle={data ? `${data.length} مورد · المستحق لهم ${total} د.أ` : undefined}
        actions={can(user?.role, 'suppliersEdit') && <Button icon="plus" onClick={() => setCreating(true)}>مورد جديد</Button>} />
      <Card className="mb-4" bodyClass="p-3"><SearchInput value={search} onChange={setSearch} placeholder="الاسم أو الرمز أو الهاتف" /></Card>
      {error && <ErrorBox message={error} retry={reload} />}
      {loading && !data ? <Loading /> : data && (
        data.length === 0 ? (
          <Card><EmptyState title="لا يوجد موردون بعد" hint="أضف الموردين الذين تشتري منهم البضاعة لتتابع فواتيرهم وذممهم" icon="truck"
            action={can(user?.role, 'suppliersEdit') && <Button icon="plus" onClick={() => setCreating(true)}>مورد جديد</Button>} /></Card>
        ) : (
          <TableWrap tall>
            <table className="tbl">
              <thead><tr><th>الرمز</th><th>المورد</th><th>الهاتف</th><th className="n">مدة السداد</th><th>آخر شراء</th><th className="n">المستحق له</th><th>الحالة</th></tr></thead>
              <tbody>
                {data.map((r) => (
                  <tr key={r.id} className="clickable" onClick={() => router.push(`/suppliers/${r.id}`)}>
                    <td className="text-muted"><span className="num">{r.code}</span></td>
                    <td><div className="font-medium">{r.name}</div>{r.contact_name && <div className="text-xs text-muted">{r.contact_name}</div>}</td>
                    <td><span className="num text-muted">{r.phone ?? '—'}</span></td>
                    <td className="n"><span className="num">{r.payment_terms_days}</span> <span className="text-xs text-muted">يوم</span></td>
                    <td><span className="num text-muted">{r.last_purchase_at ? fmtDate(r.last_purchase_at) : '—'}</span></td>
                    <td className="n font-semibold"><Money v={r.balance} signed /></td>
                    <td>{r.is_active ? <Badge tone="ok" dot>فعّال</Badge> : <Badge>موقوف</Badge>}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={5}>الإجمالي</td><td className="n"><Money v={total} /></td><td /></tr></tfoot>
            </table>
          </TableWrap>
        )
      )}
      {creating && <SupplierModal onClose={() => setCreating(false)} onDone={(r) => router.push(`/suppliers/${r.id}`)} />}
    </>
  );
}
