import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { Sequelize } from 'sequelize';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import type { EnvironmentVariables } from '../src/config/env.validation';
import { buildSequelizeOptions } from '../src/database/sequelize-options';

/**
 * Runs against a real SQL Server: start it first with
 * `docker compose up -d mssql db-init` (see README). Like every E2E file, it
 * connects to job_tracker_test (set by test/e2e-setup.ts), which must have
 * been created once with db-init.
 */
describe('GET /health (e2e)', () => {
  let app: INestApplication<App>;

  afterEach(async () => {
    await app.close();
  });

  it('returns 200 when SQL Server is reachable', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    const response = await request(app.getHttpServer()).get('/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok', checks: { database: 'up' } });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('returns 503 when SQL Server is unreachable', async () => {
    // Same configuration, but pointed at a port where nothing listens.
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(Sequelize)
      .useFactory({
        inject: [ConfigService],
        factory: (config: ConfigService<EnvironmentVariables, true>) =>
          new Sequelize(
            buildSequelizeOptions({
              DB_HOST: '127.0.0.1',
              DB_PORT: 1,
              DB_NAME: config.get('DB_NAME', { infer: true }),
              DB_USER: config.get('DB_USER', { infer: true }),
              DB_PASSWORD: config.get('DB_PASSWORD', { infer: true }),
              DB_ENCRYPT: config.get('DB_ENCRYPT', { infer: true }),
              DB_TRUST_SERVER_CERTIFICATE: config.get(
                'DB_TRUST_SERVER_CERTIFICATE',
                { infer: true },
              ),
            }),
          ),
      })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();

    const response = await request(app.getHttpServer()).get('/health');

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      status: 'error',
      checks: { database: 'down' },
    });
  });
});
