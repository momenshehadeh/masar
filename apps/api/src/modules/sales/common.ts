import { ctx, q1 } from '../../common/db';
import { AppError, forbidden, notFound } from '../../common/errors';
import { distanceMeters } from '../../common/geo';

export interface Tenant {
  id: string; name: string; tax_number: string | null; prices_include_tax: boolean;
  geofence_m: number; enforce_geofence: boolean; return_auto_approve_limit: string;
}

export async function tenant(): Promise<Tenant> {
  return (await q1<Tenant>(`SELECT * FROM tenants WHERE id = app_tenant_id()`))!;
}

export interface CustomerRow {
  id: string; name: string; tax_number: string | null; price_list_id: string | null; credit_limit: string;
  payment_terms_days: number; assigned_rep_id: string | null; is_active: boolean; lat: string | null; lng: string | null;
}

/** العميل + قفل سطره لتسلسل عمليات الائتمان المتزامنة على نفس العميل */
export async function lockCustomer(id: string): Promise<CustomerRow> {
  const c = await q1<CustomerRow>(`SELECT * FROM customers WHERE id = $1 FOR UPDATE`, [id]);
  if (!c) throw notFound('العميل');
  if (!c.is_active) throw new AppError('CUSTOMER_INACTIVE', `العميل ${c.name} موقوف`);
  return c;
}

/** المندوب يعمل على عملائه وسيارته فقط */
export async function repContext(customer: CustomerRow): Promise<{ repId: string; vanId: string }> {
  const c = ctx();
  if (c.role !== 'rep') throw forbidden('هذه العملية من تطبيق المندوب فقط');
  if (customer.assigned_rep_id && customer.assigned_rep_id !== c.userId) throw forbidden('هذا العميل ليس ضمن عملائك');
  const van = await q1<{ id: string; is_active: boolean }>(`SELECT id, is_active FROM warehouses WHERE rep_id = $1 AND type = 'van'`, [c.userId]);
  if (!van || !van.is_active) throw new AppError('NO_VAN', 'لا توجد سيارة مخصصة لك');
  return { repId: c.userId!, vanId: van.id };
}

/** التحقق من الموقع: المسافة بين المندوب والعميل */
export function checkGeofence(t: Tenant, customer: CustomerRow, lat?: number | null, lng?: number | null) {
  if (customer.lat == null || customer.lng == null) return { distance: null as number | null, outside: false };
  if (lat == null || lng == null) {
    if (t.enforce_geofence) throw new AppError('LOCATION_REQUIRED', 'يجب تفعيل الموقع لإصدار المستند');
    return { distance: null, outside: false };
  }
  const distance = Math.round(distanceMeters(lat, lng, Number(customer.lat), Number(customer.lng)) * 10) / 10;
  const outside = distance > t.geofence_m;
  if (outside && t.enforce_geofence) {
    throw new AppError('OUTSIDE_GEOFENCE', `أنت على بعد ${Math.round(distance)} متر من موقع العميل؛ المسموح ${t.geofence_m} متر`, 403, { distance });
  }
  return { distance, outside };
}
