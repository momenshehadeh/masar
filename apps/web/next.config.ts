import type { NextConfig } from 'next';

// على منصات الاستضافة يكفي تمرير اسم مضيف الخادم (API_HOST)، ونبني منه رابط الواجهة البرمجية
const apiUrl =
  process.env.NEXT_PUBLIC_API_URL ||
  (process.env.API_HOST ? `https://${process.env.API_HOST.replace(/^https?:\/\//, '')}/api` : undefined);

// في صورة Docker الموحّدة: الواجهة تمرّر /api و /uploads للخادم الداخلي على نفس الحاوية
const internalApi = process.env.API_INTERNAL_URL?.replace(/\/$/, '');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  output: process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
  env: apiUrl ? { NEXT_PUBLIC_API_URL: apiUrl } : {},
  async rewrites() {
    if (!internalApi) return [];
    return [
      { source: '/api/:path*', destination: `${internalApi}/api/:path*` },
      { source: '/uploads/:path*', destination: `${internalApi}/uploads/:path*` },
    ];
  },
};

export default nextConfig;
