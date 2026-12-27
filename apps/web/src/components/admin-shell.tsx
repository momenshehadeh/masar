'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Me, useAuth } from '@/lib/auth';
import { DEMO } from '@/lib/demo';
import { can, Perm, ROLE_LABEL } from '@/lib/roles';
import { CartonCalc } from './carton-calc';
import { Icon } from './icons';
import { Logo } from './logo';
import { cx, Spinner } from './ui';

/** feature: ميزة إضافية لا تظهر إلا للشركات المفعّلة لها */
interface Item { href: string; label: string; icon: string; perm?: Perm; feature?: string; match?: string }
interface Group { label?: string; items: Item[] }

const NAV: Group[] = [
  { items: [{ href: '/dashboard', label: 'لوحة التحكم', icon: 'dashboard' }, { href: '/assistant', label: 'المساعد الذكي', icon: 'sparkles', feature: 'ai_assistant' }] },
  {
    label: 'المبيعات',
    items: [
      { href: '/invoices', label: 'الفواتير', icon: 'invoice', perm: 'salesView' },
      { href: '/orders', label: 'الطلبيات', icon: 'list', perm: 'orders' },
      { href: '/returns', label: 'المرتجعات والتوالف', icon: 'return', perm: 'returnsView' },
      { href: '/payments', label: 'التحصيل', icon: 'cash', perm: 'salesView' },
      { href: '/settlements', label: 'تسويات المندوبين', icon: 'scale', perm: 'settlements' },
      { href: '/customers', label: 'العملاء', icon: 'users', perm: 'salesView' },
      { href: '/promotions', label: 'العروض', icon: 'tag', perm: 'promotions' },
    ],
  },
  {
    label: 'المخزون',
    items: [
      { href: '/products', label: 'الأصناف', icon: 'tag' },
      { href: '/stock', label: 'أرصدة المخزون', icon: 'box', match: '/stock$' },
      { href: '/stock/warehouses', label: 'المستودعات والسيارات', icon: 'warehouse', perm: 'warehousesView' },
      { href: '/stock/movements', label: 'حركات الأصناف', icon: 'refresh', perm: 'stockDocs' },
      { href: '/stock/report', label: 'تقرير المخزون', icon: 'chart', perm: 'stockDocs' },
      { href: '/stock/documents', label: 'مستندات المخزون', icon: 'list', perm: 'stockDocs' },
      { href: '/stock/expiring', label: 'قريبة الانتهاء', icon: 'clock', perm: 'expiringView' },
    ],
  },
  {
    label: 'المشتريات',
    items: [
      { href: '/purchases', label: 'استلام البضاعة', icon: 'invoice', perm: 'purchasesView' },
      { href: '/suppliers', label: 'الموردون', icon: 'truck', perm: 'purchasesView' },
      { href: '/supplier-payments', label: 'سندات الصرف', icon: 'cash', perm: 'purchasesView' },
      { href: '/reports/ap-aging', label: 'أعمار ذمم الموردين', icon: 'clock', perm: 'purchasesView' },
    ],
  },
  {
    label: 'المالية',
    items: [
      { href: '/expenses', label: 'المصاريف', icon: 'invoice', perm: 'finance' },
      { href: '/cheques', label: 'دفتر الشيكات', icon: 'book', perm: 'finance' },
      { href: '/money', label: 'الصناديق والبنوك', icon: 'cash', perm: 'finance' },
    ],
  },
  {
    label: 'السيارات والموظفون',
    items: [
      { href: '/vehicles', label: 'السيارات', icon: 'truck', perm: 'vehicles' },
      { href: '/employees', label: 'الموظفون والسلف', icon: 'users', perm: 'payroll' },
      { href: '/payroll', label: 'الرواتب', icon: 'cash', perm: 'payroll' },
    ],
  },
  {
    label: 'التقارير',
    items: [
      { href: '/reports/products', label: 'ربحية الأصناف', icon: 'chart', perm: 'reports' },
      { href: '/reports/sales', label: 'تحليل المبيعات', icon: 'chart', perm: 'reports' },
      { href: '/reports/ar-aging', label: 'أعمار الذمم', icon: 'clock', perm: 'reports' },
      { href: '/reports/van', label: 'مطابقة السيارة', icon: 'truck', perm: 'stockReports' },
      { href: '/reports/returns', label: 'تحليل المرتجعات', icon: 'return', perm: 'stockReports' },
    ],
  },
  {
    label: 'المحاسبة',
    items: [
      { href: '/accounting/accounts', label: 'دليل الحسابات', icon: 'book', perm: 'accounting' },
      { href: '/accounting/journal', label: 'القيود اليومية', icon: 'list', perm: 'accounting' },
      { href: '/accounting/trial-balance', label: 'ميزان المراجعة', icon: 'scale', perm: 'accounting' },
      { href: '/accounting/income-statement', label: 'قائمة الدخل', icon: 'chart', perm: 'accounting' },
      { href: '/accounting/balance-sheet', label: 'الميزانية العمومية', icon: 'book', perm: 'accounting' },
      { href: '/accounting/tax', label: 'تقرير الضريبة', icon: 'invoice', perm: 'accounting' },
      { href: '/accounting/closing', label: 'الإقفال الشهري', icon: 'lock', perm: 'accounting' },
    ],
  },
];

function settingsVisible(role: Parameters<typeof can>[0]) {
  return can(role, 'settingsManage') || can(role, 'taxEdit') || can(role, 'priceListsCreate') || can(role, 'regionsCreate') || can(role, 'einvoice');
}

/** صفحات خارج القائمة أو أدق منها؛ الأطول أولاً */
const PAGE_PERMS: Array<[RegExp, Perm]> = [
  [/^\/customers\/(new|[^/]+\/edit)$/, 'customersEdit'],
  [/^\/products\/new$/, 'productsEdit'],
  [/^\/stock\/receipt$/, 'receipts'],
  [/^\/stock\/transfer$/, 'transfers'],
  [/^\/stock\/adjustment$/, 'adjustments'],
  [/^\/accounting\/journal\/new$/, 'accounting'],
];

// نسخة العرض تعرض كل المزايا
const featureOn = (user: Me, f?: string) => !f || DEMO || (user.features ?? []).includes(f);

function pageAccess(user: Me, pathname: string): 'ok' | 'role' | 'feature' {
  if (pathname === '/settings' || pathname.startsWith('/settings/')) return settingsVisible(user.role) ? 'ok' : 'role';
  const exact = PAGE_PERMS.find(([re]) => re.test(pathname));
  if (exact) return can(user.role, exact[1]) ? 'ok' : 'role';
  const item = NAV.flatMap((g) => g.items)
    .filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
  if (item?.perm && !can(user.role, item.perm)) return 'role';
  return featureOn(user, item?.feature) ? 'ok' : 'feature';
}

function NoAccess({ reason }: { reason: 'role' | 'feature' }) {
  return (
    <div className="mx-auto mt-16 max-w-md text-center">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-surface-3 text-muted"><Icon name="lock" size={26} /></div>
      {reason === 'role' ? (
        <>
          <h1 className="text-lg font-semibold">هذه الصفحة ليست ضمن صلاحياتك</h1>
          <p className="mt-1 text-sm text-muted">إذا كنت تحتاجها في عملك، اطلب من مدير النظام تعديل دورك.</p>
        </>
      ) : (
        <>
          <h1 className="text-lg font-semibold">هذه الميزة غير مفعّلة لشركتك</h1>
          <p className="mt-1 text-sm text-muted">هي ميزة إضافية فوق النظام الأساسي. تواصل معنا لتفعيلها.</p>
        </>
      )}
      <Link href="/dashboard" className="mt-5 inline-block text-sm font-medium text-brand-fg hover:underline">الرجوع للرئيسية</Link>
    </div>
  );
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const { user, ready, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [calc, setCalc] = useState(false);

  useEffect(() => {
    if (!ready) return;
    if (!user) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
    else if (user.role === 'rep') router.replace('/rep');
  }, [ready, user, router, pathname]);

  useEffect(() => setOpen(false), [pathname]);

  const groups = useMemo(() => {
    if (!user) return [];
    const gs = NAV.map((g) => ({ ...g, items: g.items.filter((i) => (!i.perm || can(user.role, i.perm)) && featureOn(user, i.feature)) }))
      .filter((g) => g.items.length);
    if (settingsVisible(user.role)) gs.push({ label: 'النظام', items: [{ href: '/settings', label: 'الإعدادات', icon: 'settings' }] });
    return gs;
  }, [user]);

  if (!ready || !user || user.role === 'rep') {
    return <div className="flex min-h-dvh items-center justify-center text-muted"><Spinner size={28} /></div>;
  }

  const active = (i: Item) => (i.match ? new RegExp(`^${i.match}`).test(pathname) : pathname === i.href || pathname.startsWith(`${i.href}/`));

  const nav = (
    <nav className="flex h-full flex-col">
      <div className="flex items-center gap-3 px-4 py-4">
        <Logo size={34} />
        <div className="min-w-0">
          <div className="text-lg font-bold leading-tight">رصّتنا</div>
          <div className="truncate text-xs text-muted">{user.tenant_name}</div>
        </div>
      </div>
      <button type="button" onClick={() => { setOpen(false); setCalc(true); }}
        className="mx-3 mb-3 flex items-center justify-center gap-2 rounded-lg border border-line-strong py-2 text-sm font-medium hover:bg-surface-3">
        <Icon name="calculator" size={17} className="text-brand-fg" /> حاسبة الكرتونة
      </button>
      <div className="flex-1 space-y-3 overflow-y-auto px-3 pb-4">
        {groups.map((g, gi) => (
          <div key={gi}>
            {g.label && <div className="px-2 pb-1 text-[0.7rem] font-semibold tracking-wide text-faint">{g.label}</div>}
            <ul className="space-y-0.5">
              {g.items.map((i) => (
                <li key={i.href}>
                  <Link href={i.href} aria-current={active(i) ? 'page' : undefined}
                    className={cx('flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm transition',
                      active(i) ? 'bg-brand-soft font-semibold text-brand-fg' : 'text-fg/85 hover:bg-surface-3')}>
                    <Icon name={i.icon} size={17} className={active(i) ? '' : 'text-muted'} />
                    {i.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-line p-3">
        <div className="flex items-center gap-2.5 rounded-lg px-2 py-1.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-accent-soft font-bold text-accent">{user.full_name.slice(0, 1)}</div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">{user.full_name}</div>
            <div className="text-xs text-muted">{ROLE_LABEL[user.role]}</div>
          </div>
          <button onClick={logout} className="rounded-lg p-2 text-muted hover:bg-surface-3 hover:text-bad" title="تسجيل الخروج" aria-label="تسجيل الخروج">
            <Icon name="logout" />
          </button>
        </div>
      </div>
    </nav>
  );

  return (
    <div className="flex min-h-dvh">
      {/* sidebar (desktop) */}
      <aside className="no-print sticky top-0 hidden h-dvh w-64 shrink-0 border-e border-line bg-surface lg:block">{nav}</aside>
      {/* drawer (mobile) */}
      <div className={cx('no-print fixed inset-0 z-40 lg:hidden', open ? '' : 'pointer-events-none')}>
        <div className={cx('absolute inset-0 bg-black/40 transition-opacity', open ? 'opacity-100' : 'opacity-0')} onClick={() => setOpen(false)} />
        <aside className={cx('absolute inset-y-0 start-0 w-72 max-w-[85vw] bg-surface shadow-xl transition-transform duration-200', open ? 'translate-x-0' : 'translate-x-full')}>
          {nav}
        </aside>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-surface/90 px-4 backdrop-blur lg:hidden">
          <button onClick={() => setOpen(true)} className="-ms-2 rounded-lg p-2 hover:bg-surface-3" aria-label="القائمة"><Icon name="menu" size={22} /></button>
          <Logo size={26} />
          <span className="font-bold">رصّتنا</span>
          <span className="min-w-0 flex-1 truncate text-xs text-muted">{user.tenant_name}</span>
          <button onClick={() => setCalc(true)} className="-me-2 rounded-lg p-2 hover:bg-surface-3" aria-label="حاسبة الكرتونة"><Icon name="calculator" size={20} /></button>
        </header>
        <main className="print-area mx-auto w-full max-w-[1400px] flex-1 px-4 py-5 sm:px-6 lg:py-7">{(() => { const a = pageAccess(user, pathname); return a === 'ok' ? children : <NoAccess reason={a} />; })()}</main>
      </div>
      {calc && <CartonCalc onClose={() => setCalc(false)} />}
    </div>
  );
}
