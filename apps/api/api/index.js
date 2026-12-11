// نقطة دخول الخادم على Vercel: تطبيق NestJS واحد يُنشأ مرة لكل نسخة ويخدم كل طلبات /api.
// الكود المبني في dist يُنتَج بأمر البناء (pnpm build) قبل تجميع الدالة.
require('reflect-metadata');
const { createApp } = require('../dist/app.factory');

let server;

module.exports = async (req, res) => {
  if (!server) {
    server = createApp().then(async (app) => {
      await app.init();
      return app.getHttpAdapter().getInstance();
    });
    server.catch(() => { server = undefined; });
  }
  const handle = await server;
  return handle(req, res);
};
