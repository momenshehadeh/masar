import { z } from 'zod';
import { ctx } from './db';
import { AppError } from './errors';

/** أقدم مستند يُقبل من تطبيق المندوب بعد عمله بدون إنترنت */
export const OFFLINE_MAX_AGE_DAYS = 7;

/** وقت إنشاء المستند على جهاز المندوب (ISO مع المنطقة الزمنية) */
export const zOccurredAt = z.string().datetime({ offset: true }).optional();

/**
 * وقت المستند الفعلي عند مزامنته لاحقاً من التطبيق.
 * يُقبل من المندوب فقط؛ الوقت المستقبلي (ساعة الجهاز متقدمة) يُعامل كالآن،
 * والأقدم من الحد يُرفض حتى لا تُدرج مستندات بتواريخ قديمة.
 */
export function offlineTime(occurredAt?: string): Date | undefined {
  if (!occurredAt || ctx().role !== 'rep') return undefined;
  const t = new Date(occurredAt);
  const now = Date.now();
  if (t.getTime() >= now) return undefined;
  if (now - t.getTime() > OFFLINE_MAX_AGE_DAYS * 86400000) {
    throw new AppError('OFFLINE_TOO_OLD', `المستند أقدم من ${OFFLINE_MAX_AGE_DAYS} أيام ولا يمكن مزامنته؛ راجع المشرف أو تأكد من تاريخ الجهاز`, 422);
  }
  return t;
}
