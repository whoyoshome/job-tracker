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
 * The Applications API with SQL Server unreachable: Sequelize points at a
 * port where nothing listens, so no request can reach any database.
 *
 * Exception to rule 1 of applications.e2e-spec.ts: this file has no
 * assertConnectedToE2eDatabase or clearApplications hooks, because they
 * would fail with a ConnectionError against port 1. Its only rule: one live
 * app per file. It lives in its own file because Model.init rebinds the
 * static Application model, and Jest gives each file its own module registry.
 *
 * Errors raised in the middle of a query (ETIMEOUT, ECONNRESET, ...) are
 * covered by the filter's unit tests: reproducing them here would require
 * stopping SQL Server during a request.
 */
describe('Applications API with the database unavailable (e2e)', () => {
  let app: INestApplication<App> | undefined;

  function http() {
    if (!app) throw new Error('The application did not start');
    return request(app.getHttpServer());
  }

  beforeAll(async () => {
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
  });

  afterAll(async () => {
    await app?.close();
  });

  const UNAVAILABLE = {
    statusCode: 503,
    message: 'Database unavailable',
    error: 'Service Unavailable',
  };

  it('GET /applications returns 503', async () => {
    const response = await http().get('/applications');

    expect(response.status).toBe(503);
    expect(response.body).toEqual(UNAVAILABLE);
  });

  it('a valid POST /applications returns 503', async () => {
    const response = await http().post('/applications').send({
      company: 'Acme',
      role: 'Backend Engineer',
      source: 'linkedin',
      appliedAt: '2026-12-03',
    });

    expect(response.status).toBe(503);
    expect(response.body).toEqual(UNAVAILABLE);
  });
});
