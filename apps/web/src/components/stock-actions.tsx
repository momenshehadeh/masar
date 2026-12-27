'use client';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/roles';
import { LinkButton } from './ui';

export function StockActions() {
  const { user } = useAuth();
  const r = user?.role;
  return (
    <>
      {can(r, 'receipts') && <LinkButton href="/purchases/new" variant="primary" icon="plus" size="sm">استلام بضاعة</LinkButton>}
      {can(r, 'transfers') && <>
        <LinkButton href="/stock/transfer?type=transfer" icon="refresh" size="sm">سحب من المستودع</LinkButton>
        <LinkButton href="/stock/transfer?type=load" icon="truck" size="sm">تحميل سيارة</LinkButton>
        <LinkButton href="/stock/transfer?type=unload" icon="truck" size="sm">تفريغ سيارة</LinkButton>
        <LinkButton href="/stock/transfer?type=damage_writeoff" icon="trash" size="sm">إتلاف</LinkButton>
      </>}
      {can(r, 'adjustments') && <LinkButton href="/stock/adjustment" icon="scale" size="sm">تسوية جرد</LinkButton>}
    </>
  );
}

