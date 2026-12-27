export const REASON_LABEL: Record<string, string> = {
  wrong_order: 'خطأ في الطلب',
  overstock: 'زيادة عن الحاجة',
  slow_moving: 'بطيء الحركة',
  customer_closed: 'إغلاق المحل',
  price_issue: 'مشكلة سعر',
  expired: 'منتهي الصلاحية',
  broken: 'مكسور',
  swollen: 'منفوخ',
  bad_storage: 'تخزين سيء',
  manufacturing_defect: 'عيب تصنيع',
  other: 'أخرى',
};

export const NO_SALE_REASONS: Array<[string, string]> = [
  ['closed', 'المحل مغلق'],
  ['has_stock', 'لديه بضاعة كافية'],
  ['no_cash', 'لا يوجد سيولة'],
  ['owner_absent', 'صاحب المحل غير موجود'],
  ['refused', 'رفض الشراء'],
  ['other', 'سبب آخر'],
];

export const PAYMENT_TYPE: Record<string, string> = { cash: 'نقدي', credit: 'آجل' };
export const PAY_METHOD: Record<string, string> = { cash: 'نقداً', cheque: 'شيك', transfer: 'حوالة بنكية' };
export const REFUND_METHOD: Record<string, string> = { credit: 'خصم من الذمة', cash: 'نقداً' };
export const RETURN_KIND: Record<string, string> = { return: 'مرتجع', damage: 'تالف' };
export const RETURN_STATUS: Record<string, string> = { pending: 'بانتظار الاعتماد', approved: 'معتمد', rejected: 'مرفوض' };
export const EINV_STATUS: Record<string, string> = { pending: 'بانتظار الإرسال', accepted: 'مقبولة', failed: 'فشل الإرسال', skipped: 'لم تُرسل (ملغاة)' };
export const WAREHOUSE_TYPE: Record<string, string> = { main: 'رئيسي', branch: 'ثانوي', van: 'سيارة', damaged: 'توالف' };
export const STOCK_DOC_TYPE: Record<string, string> = {
  receipt: 'استلام بضاعة', purchase_return: 'مرتجع مشتريات', load: 'تحميل سيارة', unload: 'تفريغ سيارة', transfer: 'سحب من المستودع', adjustment: 'تسوية جرد', damage_writeoff: 'إتلاف',
};
export const ACCOUNT_TYPE: Record<string, string> = { asset: 'أصول', liability: 'خصوم', equity: 'حقوق ملكية', revenue: 'إيرادات', expense: 'مصاريف' };
export const SOURCE_TYPE: Record<string, string> = {
  invoice: 'فاتورة مبيعات', return: 'مرتجع', damage: 'تالف', payment: 'سند قبض', settlement: 'تسوية نقدية', receipt: 'استلام بضاعة', purchase_return: 'مرتجع مشتريات',
  supplier_payment: 'سند صرف', supplier_opening: 'رصيد افتتاحي', expense: 'مصروف', expense_void: 'إلغاء مصروف',
  money_transfer: 'تحويل بين حسابات', cheque_clear: 'تحصيل/صرف شيك', cheque_bounce: 'ارتداد شيك',
  payroll: 'مسيّر رواتب', payroll_payment: 'دفع رواتب', employee_advance: 'سلفة موظف',
  adjustment: 'تسوية جرد', damage_writeoff: 'إتلاف', manual: 'قيد يدوي', load: 'تحميل', unload: 'تفريغ', transfer: 'تحويل',
};
export const TAX_KIND: Record<string, string> = { standard: 'عامة', reduced: 'مخفّضة', zero: 'نسبة صفر', exempt: 'معفى' };
export const VISIT_OUTCOME: Record<string, string> = { sale: 'بيع', no_sale: 'بدون بيع', collection: 'تحصيل', return: 'مرتجع' };
export const DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

export const ORDER_STATUS: Record<string, { label: string; tone: 'info' | 'ok' | 'neutral' | 'accent' }> = {
  pending_approval: { label: 'بانتظار موافقة المدير', tone: 'accent' },
  open: { label: 'مفتوحة', tone: 'info' }, fulfilled: { label: 'منفذة', tone: 'ok' }, cancelled: { label: 'ملغاة', tone: 'neutral' },
};

/** سبب حركة الصنف */
export const MOVEMENT_TYPE: Record<string, string> = {
  ...STOCK_DOC_TYPE, invoice: 'بيع', return: 'مرتجع من عميل', damage: 'تالف من عميل', invoice_cancel: 'إلغاء فاتورة',
};
