import { Icon } from '@/components/icons';
import { Logo } from '@/components/logo';
import { cx, Spinner } from '@/components/ui';
import { fmtTime } from '@/lib/format';
import { ActivityPage } from './pages/activity';
import { CustomerPage } from './pages/customer';
import { CustomersPage } from './pages/customers';
import { DocPage } from './pages/doc';
import { InvoicePage } from './pages/invoice';
import { LoginPage } from './pages/login';
import { PaymentPage } from './pages/payment';
import { ReturnPage } from './pages/return';
import { SettingsPage } from './pages/settings';
import { StockPage } from './pages/stock';
import { TodayPage } from './pages/today';
import { OrdersPage } from './pages/orders';
import { isCreditRep } from './lib/types';
import { match, useRoute } from './lib/router';
import { useStore } from './lib/store';

const TABS = [
  { href: '/', label: 'اليوم', icon: 'route', on: (p: string) => p === '/' },
  { href: '/customers', label: 'عملائي', icon: 'users', on: (p: string) => p.startsWith('/customers') || p.startsWith('/c/') },
  { href: '/activity', label: 'نشاطي', icon: 'list', on: (p: string) => p.startsWith('/activity') || p.startsWith('/doc/') },
  { href: '/stock', label: 'السيارة', icon: 'truck', on: (p: string) => p.startsWith('/stock') },
];
/** مندوب الذمم: بدل تبويب السيارة، طلبياته */
const CREDIT_TABS = [...TABS.slice(0, 3), { href: '/orders', label: 'طلبياتي', icon: 'invoice', on: (p: string) => p.startsWith('/orders') }];

function Routes({ path, query }: { path: string; query: URLSearchParams }) {
  let m: Record<string, string> | null;
  if (path === '/') return <TodayPage />;
  if (path === '/customers') return <CustomersPage />;
  if (path === '/stock') return <StockPage />;
  if (path === '/activity') return <ActivityPage />;
  if (path === '/orders') return <OrdersPage />;
  if (path === '/settings') return <SettingsPage />;
  if ((m = match('/c/:id', path))) return <CustomerPage id={m.id} />;
  if ((m = match('/c/:id/invoice', path))) return <InvoicePage key={`i${query.get('order') ?? ''}`} id={m.id} fromOrder={query.get('order')} />;
  if ((m = match('/c/:id/order', path))) return <InvoicePage key="order" id={m.id} mode="order" />;
  if ((m = match('/c/:id/payment', path))) return <PaymentPage id={m.id} />;
  if ((m = match('/c/:id/return', path))) return <ReturnPage id={m.id} kind={query.get('kind') === 'damage' ? 'damage' : 'return'} />;
  if ((m = match('/doc/:id', path))) return <DocPage id={m.id} />;
  return <TodayPage />;
}

/** حالة الاتصال والمزامنة، ظاهرة دائماً أعلى الشاشة */
function SyncPill() {
  const { sync, pending, rejected, syncNow, session } = useStore();
  let tone = 'bg-white/15'; let label: React.ReactNode;
  if (session?.needsLogin) { tone = 'bg-accent'; label = 'سجّل الدخول للمزامنة'; }
  else if (sync.running) label = <><Spinner size={12} /> مزامنة…</>;
  else if (rejected) { tone = 'bg-bad'; label = `${rejected} مرفوض`; }
  else if (pending) { tone = 'bg-accent'; label = `${pending} بانتظار الإرسال`; }
  else if (!sync.online || sync.lastError) { tone = 'bg-white/15'; label = 'بدون إنترنت'; }
  else label = <>✓ محدّث {sync.lastOkAt && <span className="num">{fmtTime(sync.lastOkAt)}</span>}</>;
  return (
    <a href={session?.needsLogin ? '#/settings' : '#/activity'} onClick={() => { if (!session?.needsLogin) syncNow(); }}
      className={cx('flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap', tone)}>
      {label}
    </a>
  );
}

export function App() {
  const { ready, session, bundle } = useStore();
  const { path, query } = useRoute();
  if (!ready) return <div className="flex min-h-dvh items-center justify-center text-muted"><Spinner size={28} /></div>;
  if (!session || !bundle) return <LoginPage />;
  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col bg-bg">
      <header className="no-print sticky top-0 z-30 bg-brand text-white shadow-sm" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="flex h-14 items-center gap-2.5 px-4">
          <span className="rounded-[9px] ring-1 ring-white/40"><Logo size={28} className="block" /></span>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-sm font-bold">{session.user.full_name}</div>
            <div className="truncate text-[0.7rem] opacity-80">{isCreditRep(bundle) ? 'مندوب ذمم' : bundle.van?.name ?? 'بدون سيارة'} · {bundle.company.name}</div>
          </div>
          <SyncPill />
          <a href="#/settings" className="rounded-lg p-2 hover:bg-white/10" aria-label="الإعدادات"><Icon name="settings" /></a>
        </div>
      </header>
      <main className="print-area flex-1 px-4 pb-28 pt-4"><Routes path={path} query={query} /></main>
      <nav className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <ul className="mx-auto grid max-w-xl grid-cols-4">
          {(isCreditRep(bundle) ? CREDIT_TABS : TABS).map((t) => (
            <li key={t.href}>
              <a href={`#${t.href}`} aria-current={t.on(path) ? 'page' : undefined}
                className={cx('flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium', t.on(path) ? 'text-brand-fg' : 'text-muted')}>
                <span className={cx('flex h-8 w-14 items-center justify-center rounded-full transition', t.on(path) && 'bg-brand-soft')}><Icon name={t.icon} size={22} /></span>
                {t.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
