import { type INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Sequelize } from 'sequelize';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { buildSwaggerDocument, configureApp } from '../src/app.setup';
import { Application } from '../src/applications/application.model';
import type { ApplicationResponseDto } from '../src/applications/dto/application-response.dto';
import {
  assertConnectedToE2eDatabase,
  clearApplications,
} from './e2e-database';

/** A response body: the shape of ApplicationResponseDto as a plain type. */
type ApplicationBody = {
  [K in keyof ApplicationResponseDto]: ApplicationResponseDto[K];
};

/**
 * CRUD against a real SQL Server, on job_tracker_test only.
 *
 * Mandatory rules (see the PR 2b proposal, section 10):
 * 1. Every test that writes lives inside this outer describe, whose beforeAll
 *    checks the database (assertConnectedToE2eDatabase) and whose beforeEach
 *    cleans it (clearApplications). If either fails, Jest skips the tests.
 * 2. afterEach/afterAll never write or delete data: afterAll only closes the
 *    app, with app?.close(), because it runs even when beforeAll failed.
 * 3. No cleanup other than clearApplications.
 */
describe('Applications API (e2e)', () => {
  let app: INestApplication<App> | undefined;
  let sequelize: Sequelize;

  const VALID = {
    company: 'Acme',
    role: 'Backend Engineer',
    source: 'linkedin',
    appliedAt: '2026-12-03',
  };

  function http() {
    if (!app) throw new Error('The application did not start');
    return request(app.getHttpServer());
  }

  async function createApplication(
    overrides: Record<string, unknown> = {},
  ): Promise<ApplicationBody> {
    const response = await http()
      .post('/applications')
      .send({ ...VALID, ...overrides });
    expect(response.status).toBe(201);
    return response.body as ApplicationBody;
  }

  async function listedIds(): Promise<number[]> {
    const response = await http().get('/applications');
    expect(response.status).toBe(200);
    const { items } = response.body as { items: ApplicationBody[] };
    return items.map((item) => item.id);
  }

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms));

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
    sequelize = app.get(Sequelize);
    // Before any write: the connection must be on job_tracker_test.
    await assertConnectedToE2eDatabase(sequelize);
    // The static model must be bound to this app's Sequelize instance.
    if (Application.sequelize !== sequelize) {
      throw new Error(
        'Application is not bound to this app Sequelize instance',
      );
    }
  });

  beforeEach(async () => {
    await clearApplications(sequelize);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await app?.close();
  });

  describe('POST /applications', () => {
    it('creates a complete application and returns 201 with every field', async () => {
      const response = await http()
        .post('/applications')
        .send({
          ...VALID,
          source: 'getonboard',
          status: 'interview',
          followUpAt: '2026-12-10',
          contactName: 'Jane Doe',
          contactUrl: 'https://www.linkedin.com/in/jane-doe',
          salaryExpectation: '85000',
          salaryCurrency: 'USD',
          notes: 'Referred by a friend',
        });

      expect(response.status).toBe(201);
      const body = response.body as ApplicationBody;
      expect(body).toEqual({
        id: expect.any(Number) as number,
        company: 'Acme',
        role: 'Backend Engineer',
        source: 'getonboard',
        status: 'interview',
        appliedAt: '2026-12-03',
        followUpAt: '2026-12-10',
        contactName: 'Jane Doe',
        contactUrl: 'https://www.linkedin.com/in/jane-doe',
        salaryExpectation: '85000.00',
        salaryCurrency: 'USD',
        notes: 'Referred by a friend',
        createdAt: expect.stringMatching(
          /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
        ) as string,
        updatedAt: body.createdAt,
      });
    });

    it('creates a minimal application: status comes from the database DEFAULT and every nullable key is null', async () => {
      const body = await createApplication();

      expect(body.status).toBe('applied');
      expect(body).toMatchObject({
        followUpAt: null,
        contactName: null,
        contactUrl: null,
        salaryExpectation: null,
        salaryCurrency: null,
        notes: null,
      });
    });

    it('trims company, role and contactName', async () => {
      const body = await createApplication({
        company: '  Acme  ',
        role: '\tBackend Engineer ',
        contactName: ' Jane ',
      });

      expect(body).toMatchObject({
        company: 'Acme',
        role: 'Backend Engineer',
        contactName: 'Jane',
      });
    });

    it.each(['2026-12-31', '2028-02-29', '0100-01-01', '9999-12-31'])(
      'stores and returns the calendar date %s exactly',
      async (date) => {
        const created = await createApplication({
          appliedAt: date,
          followUpAt: date,
        });
        expect(created.appliedAt).toBe(date);

        const read = await http().get(`/applications/${created.id}`);
        expect(read.body).toMatchObject({ appliedAt: date, followUpAt: date });
      },
    );

    it.each([
      ['0', '0.00'],
      ['0.01', '0.01'],
      ['0.1', '0.10'],
      ['85000.5', '85000.50'],
      ['2147483647', '2147483647.00'],
      ['2147483648', '2147483648.00'],
      ['9999999999', '9999999999.00'],
      ['9999999999.99', '9999999999.99'],
    ])(
      'round-trips the amount %s through SQL Server as %s',
      async (sent, expected) => {
        const created = await createApplication({
          salaryExpectation: sent,
          salaryCurrency: 'USD',
        });
        expect(created.salaryExpectation).toBe(expected);

        const read = await http().get(`/applications/${created.id}`);
        expect((read.body as ApplicationBody).salaryExpectation).toBe(expected);
      },
    );

    it('stores a null amount as null', async () => {
      const created = await createApplication({ salaryExpectation: null });
      const read = await http().get(`/applications/${created.id}`);

      expect(created.salaryExpectation).toBeNull();
      expect((read.body as ApplicationBody).salaryExpectation).toBeNull();
    });

    it.each([
      ['a missing required field', { company: undefined }, 'company'],
      ['a whitespace-only company', { company: '   ' }, 'company'],
      ['an unknown source', { source: 'indeed' }, 'source'],
      ['a null status', { status: null }, 'status'],
      ['an impossible date', { appliedAt: '2026-02-30' }, 'appliedAt'],
      [
        'a date with a time',
        { appliedAt: '2026-12-03T10:00:00Z' },
        'appliedAt',
      ],
      ['a numeric amount', { salaryExpectation: 85000 }, 'salaryExpectation'],
      ['three decimals', { salaryExpectation: '1.234' }, 'salaryExpectation'],
      ['a lowercase currency', { salaryCurrency: 'usd' }, 'salaryCurrency'],
      ['an ftp URL', { contactUrl: 'ftp://example.com' }, 'contactUrl'],
      ['an unknown field', { salary: 1 }, 'property salary'],
    ])('rejects %s with 400', async (_case, overrides, property) => {
      const response = await http()
        .post('/applications')
        .send({ ...VALID, ...overrides });

      expect(response.status).toBe(400);
      const { message } = response.body as { message: string[] };
      expect(message.some((m) => m.startsWith(`${property} `))).toBe(true);
      expect(await listedIds()).toEqual([]);
    });

    it('rejects an amount without a currency with the exact message', async () => {
      const response = await http()
        .post('/applications')
        .send({ ...VALID, salaryExpectation: '1000' });

      expect(response.status).toBe(400);
      expect(response.body).toEqual({
        statusCode: 400,
        message: ['salaryCurrency is required when salaryExpectation is set'],
        error: 'Bad Request',
      });
      expect(await listedIds()).toEqual([]);
    });

    it('rejects 200 emojis (400 UTF-16 units) with 400, not a 500 from SQL Server', async () => {
      const response = await http()
        .post('/applications')
        .send({ ...VALID, company: '😀'.repeat(200) });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        message: ['company must be at most 200 UTF-16 code units'],
      });
    });

    it('accepts exactly 200 UTF-16 units (100 emojis) and stores them intact', async () => {
      const created = await createApplication({ company: '😀'.repeat(100) });
      const read = await http().get(`/applications/${created.id}`);

      expect((read.body as ApplicationBody).company).toBe('😀'.repeat(100));
    });

    it('rejects JSON sent as text/plain with 400 and creates nothing', async () => {
      const response = await http()
        .post('/applications')
        .set('Content-Type', 'text/plain')
        .send(JSON.stringify(VALID));

      expect(response.status).toBe(400);
      expect(await listedIds()).toEqual([]);
    });

    it('rejects malformed JSON with 400 and a string message, and creates nothing', async () => {
      const response = await http()
        .post('/applications')
        .set('Content-Type', 'application/json')
        .send('{"company":');

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        statusCode: 400,
        error: 'Bad Request',
      });
      expect(typeof (response.body as { message: unknown }).message).toBe(
        'string',
      );
      expect(await listedIds()).toEqual([]);
    });
  });

  describe('GET /applications', () => {
    it('orders by appliedAt descending, then by id descending', async () => {
      const older = await createApplication({ appliedAt: '2026-11-01' });
      const sameDayFirst = await createApplication({ appliedAt: '2026-12-01' });
      const sameDaySecond = await createApplication({
        appliedAt: '2026-12-01',
      });
      const newest = await createApplication({ appliedAt: '2026-12-15' });

      expect(await listedIds()).toEqual([
        newest.id,
        sameDaySecond.id,
        sameDayFirst.id,
        older.id,
      ]);
    });

    it('filters by status', async () => {
      await createApplication({ status: 'applied' });
      const offer = await createApplication({ status: 'offer' });

      const response = await http().get('/applications?status=offer');

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ items: [offer] });
    });

    it('returns an empty list as { items: [] }', async () => {
      const response = await http().get('/applications');

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ items: [] });
    });

    it.each([
      'status=',
      'status=bogus',
      'status=applied&status=offer',
      'sort=company',
    ])('rejects ?%s with 400', async (query) => {
      const response = await http().get(`/applications?${query}`);
      expect(response.status).toBe(400);
    });
  });

  describe('GET /applications/:id', () => {
    it('returns the application', async () => {
      const created = await createApplication();
      const response = await http().get(`/applications/${created.id}`);

      expect(response.status).toBe(200);
      expect(response.body).toEqual(created);
    });

    it('returns 404 with the exact message', async () => {
      const response = await http().get('/applications/42');

      expect(response.status).toBe(404);
      expect(response.body).toEqual({
        statusCode: 404,
        message: 'Application 42 not found',
        error: 'Not Found',
      });
    });

    it('returns 404 for the largest INT id', async () => {
      const response = await http().get('/applications/2147483647');
      expect(response.status).toBe(404);
    });

    it.each(['abc', '0', '-1', '007', '1.5', '1e3', '2147483648'])(
      'rejects the id %s with 400',
      async (id) => {
        const response = await http().get(`/applications/${id}`);
        expect(response.status).toBe(400);
      },
    );
  });

  describe('PATCH /applications/:id', () => {
    it('changes only the given fields and advances updatedAt', async () => {
      const created = await createApplication({ notes: 'first contact' });
      await sleep(20);

      const response = await http()
        .patch(`/applications/${created.id}`)
        .send({ status: 'screening' });

      expect(response.status).toBe(200);
      const body = response.body as ApplicationBody;
      expect(body).toEqual({
        ...created,
        status: 'screening',
        updatedAt: body.updatedAt,
      });
      expect(Date.parse(body.updatedAt)).toBeGreaterThan(
        Date.parse(created.updatedAt),
      );
      expect(body.createdAt).toBe(created.createdAt);

      const read = await http().get(`/applications/${created.id}`);
      expect(read.body).toEqual(body);
    });

    it('rejects null in a required field with 400', async () => {
      const created = await createApplication();
      const response = await http()
        .patch(`/applications/${created.id}`)
        .send({ company: null });

      expect(response.status).toBe(400);
    });

    it('clears a nullable field with null', async () => {
      const created = await createApplication({
        contactName: 'Jane',
        followUpAt: '2026-12-10',
      });
      const response = await http()
        .patch(`/applications/${created.id}`)
        .send({ contactName: null, followUpAt: null });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        contactName: null,
        followUpAt: null,
      });
    });

    it('clears the amount with null and keeps the currency', async () => {
      const created = await createApplication({
        salaryExpectation: '1000',
        salaryCurrency: 'USD',
      });
      const response = await http()
        .patch(`/applications/${created.id}`)
        .send({ salaryExpectation: null });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        salaryExpectation: null,
        salaryCurrency: 'USD',
      });
    });

    it('rejects an amount on a row without currency, leaving the row intact', async () => {
      const created = await createApplication();
      const response = await http()
        .patch(`/applications/${created.id}`)
        .send({ salaryExpectation: '1000' });

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        message: ['salaryCurrency is required when salaryExpectation is set'],
      });
      const read = await http().get(`/applications/${created.id}`);
      expect(read.body).toEqual(created);
    });

    it('rejects removing the currency of a row with an amount', async () => {
      const created = await createApplication({
        salaryExpectation: '1000',
        salaryCurrency: 'USD',
      });
      const response = await http()
        .patch(`/applications/${created.id}`)
        .send({ salaryCurrency: null });

      expect(response.status).toBe(400);
    });

    it('accepts amount and currency together', async () => {
      const created = await createApplication();
      const response = await http()
        .patch(`/applications/${created.id}`)
        .send({ salaryExpectation: '120000.5', salaryCurrency: 'EUR' });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        salaryExpectation: '120000.50',
        salaryCurrency: 'EUR',
      });
    });

    it('returns 404 for a missing id', async () => {
      const response = await http()
        .patch('/applications/42')
        .send({ notes: 'x' });

      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({
        message: 'Application 42 not found',
      });
    });

    it('rejects PATCH {} with 400 and the exact message, leaving the row intact', async () => {
      const created = await createApplication();
      const response = await http()
        .patch(`/applications/${created.id}`)
        .send({});

      expect(response.status).toBe(400);
      expect(response.body).toEqual({
        statusCode: 400,
        message: [
          'At least one field must be provided to update an application',
        ],
        error: 'Bad Request',
      });
      const read = await http().get(`/applications/${created.id}`);
      expect(read.body).toEqual(created);
    });

    it('rejects JSON sent as text/plain with 400, leaving the row intact', async () => {
      const created = await createApplication();
      const response = await http()
        .patch(`/applications/${created.id}`)
        .set('Content-Type', 'text/plain')
        .send(JSON.stringify({ notes: 'changed' }));

      expect(response.status).toBe(400);
      const read = await http().get(`/applications/${created.id}`);
      expect(read.body).toEqual(created);
    });
  });

  describe('DELETE /applications/:id', () => {
    it('deletes with 204; then GET and a second DELETE return 404', async () => {
      const created = await createApplication();

      const deleted = await http().delete(`/applications/${created.id}`);
      expect(deleted.status).toBe(204);
      expect(deleted.text).toBe('');

      const read = await http().get(`/applications/${created.id}`);
      expect(read.status).toBe(404);

      const again = await http().delete(`/applications/${created.id}`);
      expect(again.status).toBe(404);
    });
  });

  describe('database errors that are not about availability', () => {
    it('return the generic 500 body and log only the safe summary', async () => {
      // A real SQL Server error (8134, divide by zero) raised by a read-only
      // query on the test database, in place of the list query.
      jest
        .spyOn(Application, 'findAll')
        .mockImplementationOnce(
          () =>
            sequelize.query('SELECT 1 / 0 AS boom') as unknown as Promise<
              Application[]
            >,
        );
      const logged = jest
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);

      const response = await http().get('/applications');

      expect(response.status).toBe(500);
      expect(response.body).toEqual({
        statusCode: 500,
        message: 'Internal server error',
      });
      expect(logged).toHaveBeenCalledTimes(1);
      const [error] = logged.mock.calls[0] as [Error];
      expect(error.message).toMatch(
        /^SequelizeDatabaseError code=EREQUEST number=8134: /,
      );
      expect(error.message).not.toContain('SELECT');
    });
  });

  describe('Swagger document', () => {
    it('documents the Applications endpoints and their contract', () => {
      if (!app) throw new Error('The application did not start');
      const document = buildSwaggerDocument(app);
      const schemas = document.components?.schemas ?? {};

      expect(Object.keys(document.paths['/applications'])).toEqual(
        expect.arrayContaining(['get', 'post']),
      );
      expect(Object.keys(document.paths['/applications/{id}'])).toEqual(
        expect.arrayContaining(['get', 'patch', 'delete']),
      );
      expect(document.paths['/applications/{id}'].get?.parameters).toEqual([
        {
          name: 'id',
          required: true,
          in: 'path',
          schema: { type: 'integer', minimum: 1, maximum: 2147483647 },
        },
      ]);
      expect(schemas.ApplicationResponseDto).toMatchObject({
        properties: {
          salaryExpectation: { type: 'string', nullable: true },
        },
      });
      expect(schemas.UpdateApplicationDto).toMatchObject({
        properties: {
          status: { description: 'Omit to keep the current status' },
        },
      });
      expect(schemas.UpdateApplicationDto).not.toHaveProperty(
        'properties.status.default',
      );
    });
  });
});
