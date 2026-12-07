/** الاتصال بالخادم. الفشل نوعان: لا اتصال (نعيد المحاولة لاحقاً) أو رفض من الخادم (رسالة عربية) */
export class NetError extends Error {
  constructor() { super('لا يوجد اتصال بالخادم'); }
}
export class ApiFail extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export function normalizeServer(s: string): string {
  let v = s.trim().replace(/\/+$/, '');
  if (!v) return v;
  if (!/^https?:\/\//i.test(v)) v = `https://${v}`;
  return v.replace(/\/api$/, '');
}

export async function request<T = any>(server: string, token: string | null, path: string,
  opts: { method?: string; body?: unknown; form?: FormData; timeoutMs?: number } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.body); }
  let res: Response;
  try {
    res = await fetch(`${server}/api${path}`, {
      method: opts.method ?? (body ? 'POST' : 'GET'), headers, body, signal: AbortSignal.timeout(opts.timeoutMs ?? 25000),
    });
  } catch {
    throw new NetError();
  }
  const text = await res.text();
  let data: any = null;
  if (text) { try { data = JSON.parse(text); } catch { data = null; } }
  if (res.ok) return data as T;
  // بوابة أو وكيل لا يرد: نعاملها كانقطاع ونعيد المحاولة
  if (res.status === 401 && data === null) throw new ApiFail(401, 'UNAUTHENTICATED', 'انتهت الجلسة، سجّل الدخول من جديد');
  if (res.status >= 500 || res.status === 408 || data === null) throw new NetError();
  throw new ApiFail(res.status, data?.code ?? 'ERROR', data?.message ?? `خطأ ${res.status}`);
}
