import { useState } from 'react';
import { Button, Card, Num } from '@/components/ui';
import { fmtDateTime } from '@/lib/format';
import { navigate } from '../lib/router';
import { useStore } from '../lib/store';
import { LoginForm } from './login';

export function SettingsPage() {
  const { session, bundle, pending, rejected, logout, sync } = useStore();
  const [relogin, setRelogin] = useState(false);
  if (!session || !bundle) return null;
  const http = session.server.startsWith('http://');

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">الإعدادات</h1>
      {(session.needsLogin || relogin) && (
        <Card title="تسجيل الدخول للمزامنة">
          <p className="mb-3 text-sm text-muted">المستندات المحفوظة على الجهاز تبقى كما هي، وتُرسل بعد الدخول.</p>
          <LoginForm onDone={() => { setRelogin(false); navigate('/activity'); }} />
        </Card>
      )}
      <Card title="الحساب">
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between"><dt className="text-muted">المندوب</dt><dd>{session.user.full_name}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">الشركة</dt><dd>{bundle.company.name} (<span dir="ltr">{session.user.tenant_code}</span>)</dd></div>
          <div className="flex justify-between"><dt className="text-muted">الخادم</dt><dd dir="ltr" className="truncate">{session.server.replace(/^https?:\/\//, '')}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">آخر تحميل للبيانات</dt><dd><Num>{fmtDateTime(bundle.fetchedAt)}</Num></dd></div>
          <div className="flex justify-between"><dt className="text-muted">آخر مزامنة ناجحة</dt><dd>{sync.lastOkAt ? <Num>{fmtDateTime(sync.lastOkAt)}</Num> : '—'}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">بانتظار الإرسال</dt><dd><Num>{pending}</Num>{rejected ? <> · مرفوض <Num>{rejected}</Num></> : null}</dd></div>
        </dl>
        {http && <p className="mt-3 rounded-lg bg-warn-soft p-2 text-xs">الاتصال بالخادم غير مشفّر (بدون HTTPS). مناسب للتجربة فقط؛ اربط نطاقاً بالخادم قبل العمل الفعلي.</p>}
        {!session.needsLogin && !relogin && <Button variant="secondary" className="mt-3" onClick={() => setRelogin(true)}>تسجيل الدخول من جديد</Button>}
      </Card>
      <Card title="الخروج">
        {pending + rejected > 0 ? (
          <p className="text-sm text-bad">لا يمكن الخروج: يوجد <Num>{pending + rejected}</Num> مستند لم يصل للنظام. أرسلها أولاً من «نشاطي» حتى لا تضيع على مستخدم آخر.</p>
        ) : (
          <>
            <p className="mb-3 text-sm text-muted">الخروج يحذف بيانات العملاء والأصناف من الجهاز. تحتاج إنترنت للدخول مرة أخرى.</p>
            <Button variant="danger" icon="logout" onClick={() => { if (window.confirm('تسجيل الخروج من التطبيق؟')) logout(); }}>تسجيل الخروج</Button>
          </>
        )}
      </Card>
      <p className="text-center text-xs text-faint">رصّتنا للمندوب · الإصدار <Num>1.4.0</Num></p>
    </div>
  );
}
