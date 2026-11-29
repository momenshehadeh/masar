import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 60000,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://masar_app:masar_app@localhost:5432/masar_test',
      OWNER_DATABASE_URL: process.env.TEST_OWNER_DATABASE_URL ?? 'postgres://masar_owner:masar_owner@localhost:5432/masar_test',
      EINVOICE_INTERVAL_MS: '0',
      JWT_SECRET: 'test-secret',
      UPLOAD_DIR: '/tmp/masar-test-uploads',
    },
  },
});
