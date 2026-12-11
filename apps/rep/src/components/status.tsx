import { Badge } from '@/components/ui';
import type { LocalDoc } from '../lib/types';

export function DocStatus({ d }: { d: LocalDoc }) {
  if (d.status === 'pending') return <Badge tone="warn" dot>بانتظار الإرسال</Badge>;
  if (d.status === 'rejected') return <Badge tone="bad" dot>مرفوض</Badge>;
  return <Badge tone="ok" dot>وصل للنظام</Badge>;
}

export const DOC_LABEL: Record<LocalDoc['type'], string> = { invoice: 'فاتورة', payment: 'سند قبض', return: 'مرتجع', visit: 'زيارة بدون بيع', order: 'طلبية' };
export const docTitle = (d: LocalDoc) => (d.type === 'return' && d.view.kind === 'damage' ? 'تالف' : DOC_LABEL[d.type]);
