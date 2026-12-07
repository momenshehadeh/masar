import { getPosition, type Pos } from '@/lib/geo';
import { distanceM } from './places';
import type { Bundle, Customer } from './types';

/**
 * موقع المندوب عند إصدار المستند. GPS يعمل بدون إنترنت.
 * نطبّق قاعدة الشركة محلياً حتى لا يُرفض المستند لاحقاً عند المزامنة.
 */
export async function locate(b: Bundle, c: Customer): Promise<{ pos: Pos | null; distance: number | null; error?: string }> {
  const pos = await getPosition(12000);
  const hasLoc = c.lat != null && c.lng != null;
  const distance = pos && hasLoc ? Math.round(distanceM(pos.lat, pos.lng, Number(c.lat), Number(c.lng))) : null;
  if (b.company.enforce_geofence && hasLoc) {
    if (!pos) return { pos, distance, error: 'يجب تفعيل الموقع لإصدار المستند (الموقع يعمل بدون إنترنت)' };
    if (distance! > b.company.geofence_m) return { pos, distance, error: `أنت على بعد ${distance} متر من موقع العميل؛ المسموح ${b.company.geofence_m} متر` };
  }
  return { pos, distance };
}
