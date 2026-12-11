import type { NextConfig } from 'next';

// على منصات الاستضافة يكفي تمرير اسم مضيف الخادم (API_HOST)، ونبني منه رابط الواجهة البرمجية
// وإذا كانت الواجهة تمرّر /api لخادم داخلي (API_INTERNAL_URL) فالرابط من المتصفح هو /api على نفس الموقع
const apiUrl =
  process.env.NEXT_PUBLIC_API_URL ||
  (process.env.API_HOST ? `https://${process.env.API_HOST.replace(/^https?:\/\//, '')}/api` : undefined) ||
  (process.env.API_INTERNAL_URL ? '/api' : undefined);

// في صورة Docker الموحّدة: الواجهة تمرّر /api و /uploads للخادم الداخلي على نفس الحاوية
const internalApi = process.env.API_INTERNAL_URL?.replace(/\/$/, '');

// نسخة العرض الثابتة (GitHub Pages): NEXT_OUTPUT=export مع NEXT_PUBLIC_DEMO=1
const staticExport = process.env.NEXT_OUTPUT === 'export';
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';

// رؤوس الأمان لكل الصفحات: تمنع تضمين الموقع في إطار، وتحصر السكربتات والاتصالات بنفس الموقع
// (وبخادم الـ API إن كان على نطاق منفصل). تُطبّق في الإنتاج فقط حتى لا تعطّل أدوات التطوير.
function securityHeaders() {
  const apiOrigin = apiUrl && /^https?:\/\//.test(apiUrl) ? new URL(apiUrl).origin : '';
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    // الصور المرفوعة على Vercel Blob
    `img-src 'self' data: blob: https://*.public.blob.vercel-storage.com ${apiOrigin}`.trim(),
    "font-src 'self' data:",
    `connect-src 'self' ${apiOrigin}`.trim(),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  return [
    { key: 'Content-Security-Policy', value: csp },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'geolocation=(self), camera=(self), microphone=(), payment=()' },
  ];
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  output: staticExport ? 'export' : process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
  ...(staticExport ? { basePath, trailingSlash: true, images: { unoptimized: true } } : {}),
  env: apiUrl ? { NEXT_PUBLIC_API_URL: apiUrl } : {},
  // تطبيق المندوب المبني في public/app: صفحة واحدة تُفتح من index.html حتى يغطيها عامل الخدمة
  ...(!staticExport ? { async redirects() { return [{ source: '/app', destination: '/app/index.html', permanent: false }]; } } : {}),
  ...(!staticExport && process.env.NODE_ENV === 'production'
    ? { async headers() { return [{ source: '/:path*', headers: securityHeaders() }]; } }
    : {}),
  ...(internalApi && !staticExport
    ? {
        async rewrites() {
          return [
            { source: '/api/:path*', destination: `${internalApi}/api/:path*` },
            { source: '/uploads/:path*', destination: `${internalApi}/uploads/:path*` },
          ];
        },
      }
    : {}),
};

export default nextConfig;
