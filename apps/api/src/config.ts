const production = process.env.NODE_ENV === 'production';

/** القيم الافتراضية للتطوير فقط؛ في الإنتاج يجب ضبط كل متغير صراحة */
function req(name: string, fallback?: string): string {
  const v = process.env[name] ?? (production ? undefined : fallback);
  if (v === undefined || v === '') throw new Error(`Missing env ${name}`);
  return v;
}

function jwtSecret(): string {
  const v = req('JWT_SECRET', 'dev-only-change-me');
  if (production && (v.length < 32 || v === 'dev-only-change-me')) {
    throw new Error('JWT_SECRET must be a random string of at least 32 characters in production');
  }
  return v;
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  /** اتصال التطبيق: دور بدون صلاحيات مالك — يخضع لـ RLS */
  databaseUrl: req('DATABASE_URL', 'postgres://masar_app:masar_app@localhost:5432/masar'),
  /** اتصال المالك: للترحيل وإنشاء الشركات فقط */
  ownerDatabaseUrl: req('OWNER_DATABASE_URL', 'postgres://masar_owner:masar_owner@localhost:5432/masar'),
  appDbRole: req('APP_DB_ROLE', 'masar_app'),
  jwtSecret: jwtSecret(),
  jwtTtl: process.env.JWT_TTL ?? '12h',
  uploadDir: process.env.UPLOAD_DIR ?? 'uploads',
  einvoiceProvider: process.env.EINVOICE_PROVIDER ?? 'mock',
  einvoiceIntervalMs: Number(process.env.EINVOICE_INTERVAL_MS ?? 30000),
  timezone: process.env.TZ_NAME ?? 'Asia/Amman',
  // يقبل قائمة مفصولة بفواصل؛ اسم مضيف بدون بروتوكول يُعامل كـ https
  /** المساعد الذكي عبر Amazon Bedrock؛ صلاحيات AWS تأتي من دور الخادم (IAM role) لا من مفاتيح */
  ai: {
    enabled: process.env.AI_ENABLED === 'true',
    region: process.env.AI_AWS_REGION || process.env.AWS_REGION || 'eu-north-1',
    model: process.env.AI_MODEL || 'anthropic.claude-opus-5-5',
    fallbackModel: process.env.AI_FALLBACK_MODEL || 'anthropic.claude-opus-4-8',
    hourlyLimit: Number(process.env.AI_HOURLY_LIMIT ?? 30),
  },
  corsOrigin: (process.env.CORS_ORIGIN ?? 'http://localhost:3000')
    .split(',').map((o) => o.trim()).filter(Boolean).map((o) => (/^https?:\/\//.test(o) ? o : `https://${o}`)).join(','),
};
