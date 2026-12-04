import {
  type INestApplication,
  ValidationPipe,
  type ValidationPipeOptions,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import {
  DocumentBuilder,
  type OpenAPIObject,
  SwaggerModule,
} from '@nestjs/swagger';
import { DatabaseExceptionFilter } from './common/database-exception.filter';

/**
 * Global validation options. Exported so unit tests validate DTOs with
 * exactly the same options as the running application.
 *
 * whitelist strips undeclared fields; forbidNonWhitelisted turns them into a
 * 400 instead of silently ignoring them.
 */
export const VALIDATION_PIPE_OPTIONS: ValidationPipeOptions = {
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
};

/**
 * Applies the global configuration shared by main.ts and the E2E tests.
 * Call it after creating the application and before init()/listen(): Nest
 * binds global pipes and filters when it registers the routes.
 */
export function configureApp(app: INestApplication): void {
  app.useGlobalPipes(new ValidationPipe(VALIDATION_PIPE_OPTIONS));
  app.useGlobalFilters(
    new DatabaseExceptionFilter(app.get(HttpAdapterHost).httpAdapter),
  );
}

/** Builds the OpenAPI document served at /docs. */
export function buildSwaggerDocument(app: INestApplication): OpenAPIObject {
  const swaggerConfig = new DocumentBuilder()
    .setTitle('Job Tracker API')
    .setDescription('REST API to track job applications.')
    .setVersion('0.1.0')
    .build();
  return SwaggerModule.createDocument(app, swaggerConfig);
}
