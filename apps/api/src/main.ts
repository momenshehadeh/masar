import 'reflect-metadata';
import { createApp } from './app.factory';
import { config } from './config';

async function bootstrap() {
  const app = await createApp();
  app.enableShutdownHooks();
  await app.listen(config.port);
  console.log(`Masar API on http://localhost:${config.port}/api (docs: /api/docs)`);
}
bootstrap();
