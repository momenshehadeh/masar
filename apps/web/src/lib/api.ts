/** غلاف بسيط لـ fetch يتعامل مع التوكن والأخطاء العربية القادمة من الخادم */
import { BASE_PATH, DEMO, DemoError, demoRequest } from './demo';

export const API_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api').replace(/\/$/, '');
export const API_ORIGIN = API_URL.replace(/\/api$/, '');

const TOKEN_KEY = 'masar.token';
const USER_KEY = 'masar.user';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}

export function setSession(token: string, user: unknown) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function getStoredUser<T>(): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch { return null; }
}

export function clearSession() {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch { /* ignore */ }
}

function redirectToLogin() {
  clearSession();
  if (typeof window === 'undefined') return;
  const here = window.location.pathname.slice(BASE_PATH.length) || '/';
  if (here.startsWith('/login')) return;
  window.location.href = `${BASE_PATH}/login?next=${encodeURIComponent(here + window.location.search)}`;
}

type Opts = { method?: string; body?: unknown; form?: FormData; signal?: AbortSignal };

export async function api<T = any>(path: string, opts: Opts = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  if (DEMO) {
    try {
      return (await demoRequest(path, opts.method ?? (body ? 'POST' : 'GET'), opts.body)) as T;
    } catch (e: any) {
      if (e instanceof DemoError) {
        if (e.status === 401 && !path.startsWith('/auth/login')) redirectToLogin();
        throw new ApiError(e.status, e.code, e.message);
      }
      throw new ApiError(0, 'NETWORK', 'تعذّر تحميل بيانات العرض');
    }
  }
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { method: opts.method ?? (body ? 'POST' : 'GET'), headers, body, signal: opts.signal });
  } catch (e: any) {
    if (e?.name === 'AbortError') throw e;
    throw new ApiError(0, 'NETWORK', 'تعذّر الاتصال بالخادم — تحقق من الإنترنت وحاول مجدداً');
  }
  const text = await res.text();
  let data: any = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }
  if (!res.ok) {
    const message = (data && typeof data === 'object' && data.message) || `خطأ ${res.status}`;
    const err = new ApiError(res.status, (data && data.code) || 'ERROR', message, data?.details);
    if (res.status === 401 && !path.startsWith('/auth/login')) redirectToLogin();
    throw err;
  }
  return data as T;
}

export const get = <T = any>(path: string, signal?: AbortSignal) => api<T>(path, { signal });
export const post = <T = any>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body: body ?? {} });
export const patch = <T = any>(path: string, body: unknown) => api<T>(path, { method: 'PATCH', body });
export const put = <T = any>(path: string, body: unknown) => api<T>(path, { method: 'PUT', body });
export const del = <T = any>(path: string) => api<T>(path, { method: 'DELETE' });

export async function upload(file: File): Promise<string> {
  const form = new FormData();
  form.append('file', file);
  const r = await api<{ url: string }>('/uploads', { method: 'POST', form });
  return r.url;
}

/** رابط ملف مرفوع (المسار نسبي على خادم الـ API) */
export function fileUrl(u?: string | null): string {
  if (!u) return '';
  if (/^(https?:|data:|blob:)/.test(u)) return u;
  return `${API_ORIGIN}${u.startsWith('/') ? '' : '/'}${u}`;
}

/** يبني query string متجاهلاً القيم الفارغة */
export function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

export function errMsg(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return 'حدث خطأ غير متوقع';
}
