import type { NextConfig } from 'next';

// على منصات الاستضافة يكفي تمرير اسم مضيف الخادم (API_HOST)، ونبني منه رابط الواجهة البرمجية
const apiUrl =
  process.env.NEXT_PUBLIC_API_URL ||
  (process.env.API_HOST ? `https://${process.env.API_HOST.replace(/^https?:\/\//, '')}/api` : undefined);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  env: apiUrl ? { NEXT_PUBLIC_API_URL: apiUrl } : {},
};

export default nextConfig;
