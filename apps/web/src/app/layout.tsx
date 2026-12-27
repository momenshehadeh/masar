import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Providers } from './providers';

export const metadata: Metadata = {
  title: { default: 'رصّتنا', template: '%s · رصّتنا' },
  description: 'رصّتنا — إدارة المبيعات الميدانية والمخزون والمحاسبة للموزعين',
  applicationName: 'رصّتنا',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#0b7a71' },
    { media: '(prefers-color-scheme: dark)', color: '#0d1517' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body className="min-h-dvh">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
