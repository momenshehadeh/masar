import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.masar.rep',
  appName: 'مسار المندوب',
  webDir: 'dist',
  android: {
    // يسمح بالاتصال بخادم على عنوان IP بدون HTTPS أثناء التجربة؛ مع نطاق وHTTPS لا حاجة له
    allowMixedContent: true,
  },
  server: { androidScheme: 'https', cleartext: true },
};

export default config;
