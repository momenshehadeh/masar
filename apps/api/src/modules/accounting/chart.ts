/** دليل الحسابات الافتراضي — قابل للتعديل لكل شركة. system_key يربط القيود التلقائية بالحساب. */
export const DEFAULT_ACCOUNTS = [
  { code: '1101', name: 'الصندوق الرئيسي', type: 'asset', key: 'CASH_MAIN' },
  { code: '1102', name: 'نقدية لدى المندوبين', type: 'asset', key: 'CASH_REPS' },
  { code: '1103', name: 'شيكات برسم التحصيل', type: 'asset', key: 'CHEQUES' },
  { code: '1104', name: 'البنك', type: 'asset', key: 'BANK' },
  { code: '1201', name: 'ذمم العملاء', type: 'asset', key: 'AR' },
  { code: '1301', name: 'المخزون', type: 'asset', key: 'INVENTORY' },
  { code: '1401', name: 'ضريبة مبيعات مدخلات', type: 'asset', key: 'GST_INPUT' },
  { code: '1402', name: 'سلف الموظفين', type: 'asset', key: 'EMPLOYEE_ADVANCES' },
  { code: '2101', name: 'ذمم الموردين', type: 'liability', key: 'AP' },
  { code: '2102', name: 'شيكات آجلة الدفع', type: 'liability', key: 'CHEQUES_PAYABLE' },
  { code: '2103', name: 'رواتب مستحقة الدفع', type: 'liability', key: 'SALARIES_PAYABLE' },
  { code: '2104', name: 'الضمان الاجتماعي المستحق', type: 'liability', key: 'SSC_PAYABLE' },
  { code: '2105', name: 'ضريبة دخل الموظفين المستحقة', type: 'liability', key: 'INCOME_TAX_PAYABLE' },
  { code: '2201', name: 'ضريبة المبيعات المستحقة', type: 'liability', key: 'GST_OUTPUT' },
  { code: '3101', name: 'رأس المال', type: 'equity', key: 'CAPITAL' },
  { code: '3201', name: 'أرباح مدوّرة', type: 'equity', key: 'RETAINED' },
  { code: '4101', name: 'المبيعات', type: 'revenue', key: 'SALES' },
  { code: '4102', name: 'مردودات ومسموحات المبيعات', type: 'revenue', key: 'SALES_RETURNS' },
  { code: '4201', name: 'زيادة نقدية', type: 'revenue', key: 'CASH_OVER' },
  { code: '5101', name: 'تكلفة البضاعة المباعة', type: 'expense', key: 'COGS' },
  { code: '5201', name: 'خسائر التوالف', type: 'expense', key: 'DAMAGE_LOSS' },
  { code: '5202', name: 'عجز نقدية', type: 'expense', key: 'CASH_SHORT' },
  { code: '5203', name: 'فروقات الجرد', type: 'expense', key: 'INVENTORY_VARIANCE' },
  { code: '5301', name: 'مصاريف تشغيلية', type: 'expense', key: 'OPEX' },
  { code: '5302', name: 'رواتب وأجور', type: 'expense', key: 'SALARIES' },
  { code: '5310', name: 'مساهمة الضمان الاجتماعي (حصة الشركة)', type: 'expense', key: 'SSC_EXPENSE' },
  { code: '5311', name: 'عمولات المندوبين', type: 'expense', key: 'COMMISSIONS' },
] as const;

/** حسابات مصاريف جاهزة بدون مفتاح نظامي: تظهر كتصنيفات في شاشة المصاريف، والمحاسب يضيف غيرها (الرواتب تُسجَّل من مسيّر الرواتب) */
export const EXPENSE_ACCOUNTS = [
  { code: '5303', name: 'وقود ومحروقات' },
  { code: '5304', name: 'صيانة السيارات' },
  { code: '5305', name: 'إيجارات' },
  { code: '5306', name: 'كهرباء ومياه واتصالات' },
  { code: '5307', name: 'رسوم ورخص حكومية' },
  { code: '5308', name: 'عمولات ومصاريف بنكية' },
  { code: '5309', name: 'ضيافة ونثريات' },
] as const;

export type AccountKey = (typeof DEFAULT_ACCOUNTS)[number]['key'];
