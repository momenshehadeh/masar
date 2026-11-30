/**
 * وضع العرض الثابت (NEXT_PUBLIC_DEMO=1): الواجهة تعمل بدون خادم، وتقرأ ردوداً
 * مسجّلة مسبقاً من النظام الحقيقي (public/demo). القراءة فقط؛ أي حفظ يُرفض برسالة واضحة.
 */
export const DEMO = process.env.NEXT_PUBLIC_DEMO === '1';
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || '';

type Index = { exact: Record<string, string>; path: Record<string, string> };
type DemoUser = { login: { token: string; user: unknown }; me: unknown; password: string; set: 'admin' | 'rep' };

const cache = new Map<string, Promise<any>>();
function load<T>(file: string): Promise<T> {
  if (!cache.has(file)) {
    cache.set(file, fetch(`${BASE_PATH}/demo/${file}`).then((r) => {
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    }));
  }
  return cache.get(file)!;
}

export class DemoError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

const READ_ONLY = 'هذه نسخة عرض ثابتة للواجهة، والحفظ معطّل فيها. التعديل والإضافة متاحان في النسخة الكاملة على الخادم.';

function currentUser(): string | null {
  try {
    const t = localStorage.getItem('masar.token');
    return t && t.startsWith('demo-') ? t.slice(5) : null;
  } catch { return null; }
}

export async function demoRequest(path: string, method: string, body: unknown): Promise<unknown> {
  const users = await load<Record<string, DemoUser>>('users.json');
  if (path.startsWith('/auth/login')) {
    const b = (body ?? {}) as { tenant?: string; username?: string; password?: string };
    const u = b.username ? users[b.username] : undefined;
    if (b.tenant !== 'demo' || !u || u.password !== b.password) {
      throw new DemoError(401, 'INVALID_CREDENTIALS', 'بيانات الدخول غير صحيحة — جرّب الشركة demo والمستخدم admin وكلمة المرور admin12345');
    }
    return u.login;
  }
  const name = currentUser();
  const me = name ? users[name] : undefined;
  if (!me) throw new DemoError(401, 'UNAUTHORIZED', 'سجّل الدخول أولاً');
  if (path.startsWith('/auth/me')) return me.me;
  if (method !== 'GET') throw new DemoError(403, 'DEMO_READ_ONLY', READ_ONLY);

  const sets = me.set === 'rep' ? ['rep'] : ['admin'];
  const bare = path.split('?')[0];
  for (const s of sets) {
    const idx = await load<Index>(`index-${s}.json`);
    const file = idx.exact[path] ?? idx.path[bare];
    if (file) return structuredClone(await load(`data/${file}.json`));
  }
  throw new DemoError(404, 'DEMO_NOT_RECORDED', 'هذه البيانات غير متوفرة في نسخة العرض');
}
