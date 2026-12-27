'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Logo } from '@/components/logo';
import { Button, ErrorBox, Field } from '@/components/ui';
import { errMsg } from '@/lib/api';
import { homeFor, useAuth } from '@/lib/auth';
import { DEMO } from '@/lib/demo';

/** يقبل فقط رصّتنااً داخل نفس الموقع، حتى لا يُستغل رابط الدخول للتحويل لموقع خارجي */
function safeNext(next: string | null): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//') || /[\\\s\x00-\x1f]/.test(next)) return null;
  try {
    const u = new URL(next, window.location.origin);
    return u.origin === window.location.origin ? u.pathname + u.search : null;
  } catch { return null; }
}

function LoginForm() {
  const { login, user, ready } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [tenant, setTenant] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (DEMO) { setTenant('demo'); return; }
    try { setTenant(localStorage.getItem('masar.tenant') ?? ''); } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    if (ready && user) router.replace(homeFor(user.role));
  }, [ready, user, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const u = await login(tenant, username, password);
      const next = safeNext(params.get('next'));
      const home = homeFor(u.role);
      const ok = next && (u.role === 'rep' ? next.startsWith('/rep') : !next.startsWith('/rep'));
      router.replace(ok ? next! : home);
    } catch (err) {
      setError(errMsg(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card w-full max-w-sm space-y-4 p-6 sm:p-8">
      <div className="mb-2 flex flex-col items-center gap-3 text-center">
        <Logo size={52} />
        <div>
          <h1 className="text-2xl font-bold">رصّتنا</h1>
          <p className="mt-1 text-sm text-muted">المبيعات الميدانية والمخزون والمحاسبة</p>
        </div>
      </div>
      {DEMO && (
        <div className="rounded-lg border border-line bg-brand-soft p-3 text-sm">
          <div className="mb-2 font-medium">نسخة عرض للواجهة — البيانات تجريبية والحفظ معطّل</div>
          <div className="grid gap-1.5">
            {[['admin', 'admin12345', 'المالك — لوحة الإدارة'], ['rep1', 'rep12345', 'مندوب — واجهة الموبايل']].map(([u, p, label]) => (
              <button key={u} type="button" className="flex items-center justify-between rounded-md bg-surface px-3 py-2 text-start hover:ring-1 hover:ring-brand"
                onClick={() => { setTenant('demo'); setUsername(u); setPassword(p); }}>
                <span>{label}</span><span className="num text-muted" dir="ltr">{u} / {p}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {error && <ErrorBox message={error} />}
      <Field label="الشركة" hint="رمز الشركة كما زوّدك به المسؤول">
        <input className="input" dir="ltr" style={{ textAlign: 'right' }} value={tenant} onChange={(e) => setTenant(e.target.value)} required autoCapitalize="none" autoCorrect="off" name="tenant" placeholder="demo" />
      </Field>
      <Field label="اسم المستخدم">
        <input className="input" dir="ltr" style={{ textAlign: 'right' }} value={username} onChange={(e) => setUsername(e.target.value)} required autoCapitalize="none" autoCorrect="off" autoComplete="username" name="username" />
      </Field>
      <Field label="كلمة المرور">
        <input className="input" dir="ltr" style={{ textAlign: 'right' }} type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" name="password" />
      </Field>
      <Button type="submit" size="lg" className="w-full" loading={busy}>تسجيل الدخول</Button>
      {!DEMO && (
        <a href="/app/index.html" className="block text-center text-sm text-brand-fg">مندوب؟ افتح تطبيق المندوب الذي يعمل بدون إنترنت ←</a>
      )}
    </form>
  );
}

export default function LoginPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-gradient-to-b from-brand-soft to-bg p-4">
      <Suspense><LoginForm /></Suspense>
    </main>
  );
}
