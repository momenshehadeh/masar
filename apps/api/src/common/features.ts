import { q1 } from './db';
import { AppError } from './errors';

/**
 * المزايا الإضافية التي تُفعّل لكل شركة على حدة (من سطر أوامر المنصة).
 * ميزة جديدة تطلبها شركة = مفتاح هنا + فحص assertFeature في الخادم + feature في قائمة الواجهة.
 */
export const FEATURES = {
  ai_assistant: 'المساعد الذكي',
} as const satisfies Record<string, string>;

export type Feature = keyof typeof FEATURES;
export const ALL_FEATURES = Object.keys(FEATURES) as Feature[];
export const isFeature = (k: string): k is Feature => k in FEATURES;

export const featureOff = (f: Feature) =>
  new AppError('FEATURE_OFF', `ميزة «${FEATURES[f]}» غير مفعّلة لشركتك. تواصل معنا لتفعيلها.`, 403);

/** هل الميزة مفعّلة لشركة الطلب الحالي (داخل معاملتها) */
export async function hasFeature(f: Feature): Promise<boolean> {
  const t = await q1<{ on: boolean }>(`SELECT $1 = ANY(features) AS on FROM tenants WHERE id = app_tenant_id()`, [f]);
  return !!t?.on;
}

export async function assertFeature(f: Feature) {
  if (!(await hasFeature(f))) throw featureOff(f);
}
