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
  app.useStaticAssets(resolve(config.uploadDir), { prefix: '/uploads', index: false });
  // توثيق الواجهات مخفي في الإنتاج إلا إذا طُلب صراحة
  if (process.env.NODE_ENV !== 'production' || process.env.API_DOCS === 'true') {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('Masar API').setVersion('0.1.0').addBearerAuth().build());
    SwaggerModule.setup('api/docs', app, doc);
  }
  return app;
}
