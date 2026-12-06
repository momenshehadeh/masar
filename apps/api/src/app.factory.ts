import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { resolve } from 'node:path';
import { AppModule } from './app.module';
import { config } from './config';

export async function createApp(opts: { logger?: boolean } = {}): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: opts.logger === false ? false : undefined, bodyParser: true });
  app.useBodyParser('json', { limit: '2mb' });
  app.setGlobalPrefix('api');
  app.enableCors({ origin: config.corsOrigin.split(','), credentials: true });
  app.set('trust proxy', 1);
  app.useStaticAssets(resolve(config.uploadDir), {
    prefix: '/uploads', index: false, dotfiles: 'deny', redirect: false,
    // الملفات المرفوعة تُعرض كصور فقط، ولا يمكن تشغيلها كصفحة أو سكربت
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; sandbox");
      res.setHeader('Cache-Control', 'private, max-age=86400');
    },
  });
  // توثيق الواجهات مخفي في الإنتاج إلا إذا طُلب صراحة
  if (process.env.NODE_ENV !== 'production' || process.env.API_DOCS === 'true') {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('Masar API').setVersion('0.1.0').addBearerAuth().build());
    SwaggerModule.setup('api/docs', app, doc);
  }
  return app;
}
