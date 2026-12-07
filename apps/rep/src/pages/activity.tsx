import { useState } from 'react';
import { Icon } from '@/components/icons';
import { Button, EmptyState, Money, Num, Tabs } from '@/components/ui';
import { fmtDateTime, fmtTime, todayISO } from '@/lib/format';
import { docTitle, DocStatus } from '../components/status';
import { useStore } from '../lib/store';

export function ActivityPage() {
  const { docs, sync, syncNow, pending, rejected, session } = useStore();
  const [tab, setTab] = useState<'today' | 'pending' | 'all'>(rejected || pending ? 'pending' : 'today');
  const today = todayISO();
  const list = docs.filter((d) => tab === 'all' || (tab === 'pending' ? d.status !== 'synced' : new Date(d.createdAt).toLocaleDateString('en-CA') === today));

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">نشاطي</h1>
      <div className="card space-y-2 p-4 text-sm">
        <div className="flex items-center justify-between">
          <span className="font-semibold">المزامنة</span>
          <Button size="sm" icon="refresh" loading={sync.running} disabled={!!session?.needsLogin} onClick={() => syncNow()}>أرسل الآن</Button>
        </div>
        <div className="text-muted">
          {session?.needsLogin ? <span className="text-accent">انتهت الجلسة — سجّل الدخول من «الإعدادات» لإرسال المستندات. لا شيء ضاع.</span>
            : pending ? <><Num>{pending}</Num> مستند محفوظ على الجهاز بانتظار الإرسال.</> : 'كل المستندات وصلت للنظام.'}
        </div>
        {sync.lastOkAt && <div className="text-xs text-muted">آخر مزامنة ناجحة <Num>{fmtTime(sync.lastOkAt)}</Num></div>}
        {sync.lastError && <div className="text-xs text-warn">{sync.lastError}</div>}
      </div>

      <Tabs value={tab} onChange={setTab} tabs={[
        { key: 'today', label: 'اليوم' },
        { key: 'pending', label: `غير مرسل${pending + rejected ? ` (${pending + rejected})` : ''}` },
        { key: 'all', label: 'الكل' },
      ]} />

      {list.length === 0 ? <EmptyState title="لا توجد مستندات" icon="list" hint={tab === 'pending' ? 'كل شيء وصل للنظام' : undefined} /> : (
        <ul className="card divide-y divide-line">
          {list.map((d) => (
            <li key={d.localId}>
              <a href={`#/doc/${d.localId}`} className="flex items-center gap-3 p-3.5 active:bg-surface-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{docTitle(d)} · {d.customerName}</div>
                  <div className="text-xs text-muted"><span className="num">{d.server?.number || d.ref}</span> · <Num>{fmtDateTime(d.createdAt)}</Num></div>
                  {d.status === 'rejected' && <div className="mt-0.5 line-clamp-2 text-xs text-bad">{d.error}</div>}
                </div>
                <div className="flex flex-col items-end gap-1">
                  {(d.view.total || d.view.amount) && <Money v={d.view.total ?? d.view.amount} strong />}
                  <DocStatus d={d} />
                </div>
                <Icon name="chevronLeft" className="text-faint" />
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
