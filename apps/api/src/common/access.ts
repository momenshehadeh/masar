import { Role } from './db';

/**
 * من يقرأ ماذا. المالك owner يرى كل شيء دائماً.
 * القائمة الجانبية في الواجهة (apps/web/src/lib/roles.ts) تعكس هذا الجدول، فأي تغيير هنا يُنقل هناك.
 */
export const VIEW = {
  /** الفواتير والتحصيل والعملاء: المندوب يرى ما يخصه فقط (تقييد داخل الخدمات) */
  sales: ['rep', 'sales_manager', 'supervisor', 'accountant'],
  /** المرتجعات والتوالف: أمين المستودع يستلم البضاعة الراجعة */
  returns: ['rep', 'sales_manager', 'supervisor', 'accountant', 'storekeeper'],
  /** لوحة الأرقام والربحية وتحليل المبيعات وأعمار الذمم */
  salesReports: ['sales_manager', 'supervisor', 'accountant'],
  /** مطابقة السيارة وتحليل المرتجعات تخص حركة البضاعة أيضاً */
  stockReports: ['sales_manager', 'supervisor', 'accountant', 'storekeeper'],
  /** الموردون وفواتير الشراء وسندات الصرف */
  purchases: ['accountant', 'storekeeper', 'sales_manager'],
} satisfies Record<string, Role[]>;
