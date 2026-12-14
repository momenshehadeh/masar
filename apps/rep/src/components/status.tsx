import { Badge } from '@/components/ui';
import type { OpenOrder } from '../lib/derive';
import type { LocalDoc } from '../lib/types';

export function DocStatus({ d }: { d: LocalDoc }) {
  if (d.status === 'pending') return <Badge tone="warn" dot>بانتظار الإرسال</Badge>;
  if (d.status === 'rejected') return <Badge tone="bad" dot>مرفوض</Badge>;
  return <Badge tone="ok" dot>وصل للنظام</Badge>;
}

export const DOC_LABEL: Record<LocalDoc['type'], string> = { invoice: 'فاتورة', payment: 'سند قبض', return: 'مرتجع', visit: 'زيارة بدون بيع', order: 'طلبية' };
export const docTitle = (d: LocalDoc) => (d.type === 'return' && d.view.kind === 'damage' ? 'تالف' : DOC_LABEL[d.type]);

export function OrderStatus({ o }: { o: OpenOrder }) {
  if (o.status === 'sending') return <Badge tone="warn" dot>بانتظار الإرسال</Badge>;
  if (o.status === 'pending_approval') return <Badge tone="accent" dot>بانتظار موافقة المدير</Badge>;
  return <Badge tone="info" dot>بانتظار التجهيز</Badge>;
}
