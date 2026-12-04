import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { buildSwaggerDocument, configureApp } from './app.setup';
import type { EnvironmentVariables } from './config/env.validation';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Run onModuleDestroy/onApplicationShutdown hooks on SIGTERM/SIGINT so
  // resources such as the database pool are closed cleanly.
  app.enableShutdownHooks();

  configureApp(app);
  SwaggerModule.setup('docs', app, buildSwaggerDocument(app));

  const config = app.get(ConfigService<EnvironmentVariables, true>);
  const port = config.get('API_PORT', { infer: true });

  // 0.0.0.0 so the API is reachable through the container's published port.
  await app.listen(port, '0.0.0.0');
  Logger.log(`API listening on port ${port}`, 'Bootstrap');
}

void bootstrap();
