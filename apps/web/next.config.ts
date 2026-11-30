import type { NextConfig } from 'next';

// على منصات الاستضافة يكفي تمرير اسم مضيف الخادم (API_HOST)، ونبني منه رابط الواجهة البرمجية
const apiUrl =
  process.env.NEXT_PUBLIC_API_URL ||
  (process.env.API_HOST ? `https://${process.env.API_HOST.replace(/^https?:\/\//, '')}/api` : undefined);

// في صورة Docker الموحّدة: الواجهة تمرّر /api و /uploads للخادم الداخلي على نفس الحاوية
const internalApi = process.env.API_INTERNAL_URL?.replace(/\/$/, '');

// نسخة العرض الثابتة (GitHub Pages): NEXT_OUTPUT=export مع NEXT_PUBLIC_DEMO=1
const staticExport = process.env.NEXT_OUTPUT === 'export';
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  output: staticExport ? 'export' : process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
  ...(staticExport ? { basePath, trailingSlash: true, images: { unoptimized: true } } : {}),
  env: apiUrl ? { NEXT_PUBLIC_API_URL: apiUrl } : {},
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
