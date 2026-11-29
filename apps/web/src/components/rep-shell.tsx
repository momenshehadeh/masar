'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useAuth } from '@/lib/auth';
import { Icon } from './icons';
import { Logo } from './logo';
import { cx, Spinner } from './ui';

const TABS = [
  { href: '/rep', label: 'اليوم', icon: 'route', exact: true },
  { href: '/rep/customers', label: 'عملائي', icon: 'users' },
  { href: '/rep/activity', label: 'نشاطي', icon: 'list' },
  { href: '/rep/stock', label: 'السيارة', icon: 'truck' },
];

export function RepShell({ children }: { children: React.ReactNode }) {
  const { user, ready, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (!ready) return;
    if (!user) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    else if (user.role !== 'rep') router.replace('/dashboard');
  }, [ready, user, router, pathname]);
  if (!ready || !user || user.role !== 'rep') return <div className="flex min-h-dvh items-center justify-center text-muted"><Spinner size={28} /></div>;

  const active = (t: (typeof TABS)[number]) => (t.exact ? pathname === t.href : pathname.startsWith(t.href));
  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col bg-bg">
      <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-2.5 bg-brand px-4 text-white shadow-sm">
        <span className="rounded-[9px] ring-1 ring-white/40"><Logo size={28} className="block" /></span>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-sm font-bold">{user.full_name}</div>
          <div className="truncate text-[0.7rem] opacity-80">{user.van_name ?? 'بدون سيارة'} · {user.tenant_name}</div>
        </div>
        <button onClick={logout} className="rounded-lg p-2 hover:bg-white/10" aria-label="تسجيل الخروج"><Icon name="logout" /></button>
      </header>
      <main className="print-area flex-1 px-4 pb-28 pt-4">{children}</main>
      <nav className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <ul className="mx-auto grid max-w-xl grid-cols-4">
          {TABS.map((t) => (
            <li key={t.href}>
              <Link href={t.href} aria-current={active(t) ? 'page' : undefined}
                className={cx('flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium', active(t) ? 'text-brand-fg' : 'text-muted')}>
                <span className={cx('flex h-8 w-14 items-center justify-center rounded-full transition', active(t) && 'bg-brand-soft')}><Icon name={t.icon} size={22} /></span>
                {t.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
