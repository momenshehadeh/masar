import { AppError } from './errors';

/**
 * حدّ لمحاولات الدخول الفاشلة: 10 محاولات لكل حساب، و30 لكل عنوان IP، خلال 15 دقيقة.
 * في الذاكرة، ويكفي لخادم واحد. عند تشغيل أكثر من نسخة يُنقل إلى قاعدة البيانات.
 */
const WINDOW_MS = 15 * 60 * 1000;
const LIMITS = { account: 10, ip: 30 } as const;
const failures = new Map<string, { count: number; resetAt: number }>();

function bucket(key: string, now: number) {
  const b = failures.get(key);
  if (!b || b.resetAt <= now) return undefined;
  return b;
}

export function assertLoginAllowed(account: string, ip: string, now = Date.now()) {
  const a = bucket(`a:${account}`, now);
  const i = bucket(`i:${ip}`, now);
  if ((a && a.count >= LIMITS.account) || (i && i.count >= LIMITS.ip)) {
    const resetAt = Math.max(a?.resetAt ?? 0, i?.resetAt ?? 0);
    const minutes = Math.max(1, Math.ceil((resetAt - now) / 60000));
    throw new AppError('TOO_MANY_ATTEMPTS', `محاولات دخول كثيرة — حاول بعد ${minutes} دقيقة`, 429);
  }
}

export function recordLoginFailure(account: string, ip: string, now = Date.now()) {
  for (const key of [`a:${account}`, `i:${ip}`]) {
    const b = bucket(key, now);
    if (b) b.count += 1;
    else failures.set(key, { count: 1, resetAt: now + WINDOW_MS });
  }
  if (failures.size > 50_000) for (const [k, v] of failures) if (v.resetAt <= now) failures.delete(k);
}

export function clearLoginFailures(account: string) {
  failures.delete(`a:${account}`);
}
