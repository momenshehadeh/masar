export type Role = 'owner' | 'sales_manager' | 'supervisor' | 'accountant' | 'storekeeper' | 'rep';

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'المالك',
  sales_manager: 'مدير المبيعات',
  supervisor: 'مشرف',
  accountant: 'محاسب',
  storekeeper: 'أمين مستودع',
  rep: 'مندوب مبيعات',
};

/**
 * الصلاحيات كما يفرضها الخادم (@Roles و VIEW في apps/api/src/common/access.ts) — المالك له كل شيء.
 * *View تحدد ما يظهر في القائمة وما تفتحه الصفحات.
 */
const P = {
  salesView: ['sales_manager', 'supervisor', 'accountant'],
  returnsView: ['sales_manager', 'supervisor', 'accountant', 'storekeeper'],
  stockReports: ['sales_manager', 'supervisor', 'accountant', 'storekeeper'],
  warehousesView: ['sales_manager', 'supervisor', 'storekeeper'],
  expiringView: ['sales_manager', 'supervisor', 'storekeeper'],
  reports: ['sales_manager', 'supervisor', 'accountant'],
  usersList: ['sales_manager', 'supervisor', 'accountant', 'storekeeper'],
  usersManage: [],
  settingsManage: [],
  customersEdit: ['sales_manager', 'supervisor'],
  regionsCreate: ['sales_manager', 'supervisor'],
  /** الباركود عمود خاص بالمحاسبة (والمندوب في تطبيقه) */
  barcodeView: ['accountant'],
  productsEdit: ['sales_manager', 'storekeeper'],
  pricesEdit: ['sales_manager'],
  priceListsCreate: ['sales_manager'],
  taxEdit: ['accountant'],
  warehousesEdit: ['storekeeper', 'sales_manager'],
  stockDocs: ['storekeeper', 'supervisor', 'sales_manager', 'accountant'],
  receipts: ['storekeeper', 'accountant'],
  transfers: ['storekeeper', 'supervisor'],
  adjustments: ['storekeeper', 'accountant'],
  returnsDecide: ['supervisor', 'sales_manager'],
  paymentsCreate: ['accountant'],
  settlements: ['accountant', 'supervisor', 'sales_manager'],
  accounting: ['accountant'],
  einvoice: ['accountant'],
  einvoiceSettings: [],
  invoicesEdit: ['accountant'],
  purchasesView: ['accountant', 'storekeeper', 'sales_manager'],
  suppliersEdit: ['accountant', 'storekeeper'],
  purchasesCreate: ['storekeeper', 'accountant'],
  supplierPay: ['accountant'],
  finance: ['accountant'],
  payroll: ['accountant'],
  vehicles: ['accountant', 'sales_manager', 'supervisor', 'storekeeper'],
  vehiclesEdit: ['accountant', 'sales_manager', 'storekeeper'],
  promotions: ['sales_manager', 'accountant', 'supervisor'],
  promotionsEdit: ['sales_manager', 'accountant'],
  orders: ['sales_manager', 'supervisor', 'storekeeper', 'accountant'],
  ordersLoading: ['sales_manager', 'supervisor', 'storekeeper', 'accountant'],
  ordersCancel: ['sales_manager', 'supervisor'],
  ordersApprove: ['sales_manager', 'supervisor'],
  ordersFulfill: ['storekeeper', 'accountant', 'sales_manager'],
} satisfies Record<string, Role[]>;

export type Perm = keyof typeof P;

export function can(role: Role | undefined | null, perm: Perm): boolean {
  if (!role) return false;
  if (role === 'owner') return true;
  return (P[perm] as Role[]).includes(role);
}
