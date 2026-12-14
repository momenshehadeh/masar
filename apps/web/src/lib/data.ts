'use client';
import { useApi } from './hooks';

export interface UserRow { id: string; username: string; full_name: string; role: string; is_active: boolean; van_id: string | null; van_name: string | null; max_discount_pct: string; phone: string | null; rep_type?: string }
export interface Warehouse { id: string; code: string; name: string; type: 'main' | 'branch' | 'van' | 'damaged'; vehicle_plate: string | null; rep_id: string | null; rep_name: string | null; is_active: boolean }
export interface Region { id: string; name: string; governorate: string }
export interface PriceList { id: string; name: string; is_default: boolean; items: string }
export interface TaxCategory { id: string; code: string; name: string; kind: string; rate: string }
export interface Unit { id: string; name: string; factor: string; isBase: boolean; barcode: string | null }
export interface Product {
  id: string; sku: string; barcode: string | null; sap_code: string | null; name: string; category: string | null; base_unit: string; track_batches: boolean; is_active: boolean;
  tax_category_id: string; tax_name: string; tax_rate: string; avg_cost: string | null; units: Unit[] | null;
  prices: Array<{ priceListId: string; unitId: string; price: string }> | null; stock_qty: string;
}
export interface Settings {
  id: string; code: string; name: string; tax_number: string | null; commercial_reg: string | null; address: string | null; phone: string | null;
  currency: string; prices_include_tax: boolean; geofence_m: number; enforce_geofence: boolean; return_auto_approve_limit: string;
}

/** قائمة المستخدمين متاحة لكل الأدوار عدا المندوب */
export function useUsers(enabled = true) {
  return useApi<UserRow[]>(enabled ? '/users' : null);
}
export function useReps(enabled = true) {
  const r = useUsers(enabled);
  return { ...r, data: r.data?.filter((u) => u.role === 'rep') };
}
export const useWarehouses = () => useApi<Warehouse[]>('/warehouses');
export const useRegions = () => useApi<Region[]>('/regions');
export const usePriceLists = () => useApi<PriceList[]>('/price-lists');
export const useTaxCategories = () => useApi<TaxCategory[]>('/tax-categories');
export const useProducts = (q = '') => useApi<Product[]>(`/products${q}`);
export const useSettings = () => useApi<Settings>('/settings');
