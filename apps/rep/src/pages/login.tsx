import { useState } from 'react';
import { Logo } from '@/components/logo';
import { Button, ErrorBox, Field } from '@/components/ui';
import { ApiFail, NetError } from '../lib/http';
import { useStore } from '../lib/store';

/** نموذج الدخول: أول مرة يحتاج إنترنت لتحميل بيانات المندوب، وبعدها يعمل التطبيق بدونه */
export function LoginForm({ onDone }: { onDone?: () => void }) {
  const { login, lastServer, session } = useStore();
  const [server, setServer] = useState(session?.server ?? lastServer);
  const [editServer, setEditServer] = useState(!(session?.server ?? lastServer));
  const [tenant, setTenant] = useState(session?.user.tenant_code ?? '');
  const [username, setUsername] = useState(session?.user.username ?? '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(server, tenant.trim(), username.trim(), password);
      onDone?.();
    } catch (err) {
      setError(err instanceof NetError
        ? 'تعذّر الوصول للخادم. أول دخول يحتاج إنترنت؛ تأكد من الاتصال ومن عنوان الخادم.'
        : err instanceof ApiFail ? err.message : 'حدث خطأ غير متوقع');
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {error && <ErrorBox message={error} />}
      {editServer ? (
        <Field label="عنوان الخادم" hint="الرابط الذي يفتح عليه نظام مسار، مثل masar.company.com">
          <input className="input h-12" dir="ltr" inputMode="url" autoCapitalize="off" autoCorrect="off" value={server}
            onChange={(e) => setServer(e.target.value)} placeholder="masar.company.com" required />
        </Field>
      ) : (
        <div className="flex items-center justify-between rounded-lg bg-surface-2 px-3 py-2 text-sm">
          <span className="truncate text-muted" dir="ltr">{server.replace(/^https?:\/\//, '')}</span>
          <button type="button" className="text-brand-fg" onClick={() => setEditServer(true)}>تغيير</button>
        </div>
      )}
      <Field label="رمز الشركة"><input className="input h-12" dir="ltr" autoCapitalize="off" value={tenant} onChange={(e) => setTenant(e.target.value)} required /></Field>
      <Field label="اسم المستخدم"><input className="input h-12" dir="ltr" autoCapitalize="off" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required /></Field>
      <Field label="كلمة المرور"><input className="input h-12" dir="ltr" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
      <Button type="submit" size="xl" className="w-full" loading={busy}>{busy ? 'جارٍ الدخول وتحميل البيانات…' : 'دخول'}</Button>
    </form>
  );
}

export function LoginPage() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10" style={{ paddingTop: 'max(2.5rem, env(safe-area-inset-top))' }}>
      <div className="mb-8 text-center">
        <Logo size={56} className="mx-auto" />
        <h1 className="mt-3 text-2xl font-bold">مسار المندوب</h1>
        <p className="mt-1 text-sm text-muted">يعمل بدون إنترنت، ويرسل الفواتير تلقائياً عند الاتصال</p>
      </div>
      <div className="card p-5"><LoginForm /></div>
    </div>
  );
}
