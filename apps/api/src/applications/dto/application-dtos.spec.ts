import {
  type ArgumentMetadata,
  BadRequestException,
  ValidationPipe,
} from '@nestjs/common';
import { VALIDATION_PIPE_OPTIONS } from '../../app.setup';
import type { Application } from '../application.model';
import { ApplicationIdParamDto } from './application-id-param.dto';
import { toApplicationResponse } from './application-response.dto';
import { CreateApplicationDto } from './create-application.dto';
import { ListApplicationsQueryDto } from './list-applications-query.dto';
import { UpdateApplicationDto } from './update-application.dto';

/** The real pipe, with exactly the options of the running application. */
const pipe = new ValidationPipe(VALIDATION_PIPE_OPTIONS);

type Metatype = NonNullable<ArgumentMetadata['metatype']>;

function transform(
  metatype: Metatype,
  value: unknown,
  type: ArgumentMetadata['type'] = 'body',
): Promise<unknown> {
  return Promise.resolve(pipe.transform(value, { type, metatype }));
}

/** Validation messages of a rejected value; [] when the value passes. */
async function errorsOf(
  metatype: Metatype,
  value: unknown,
  type: ArgumentMetadata['type'] = 'body',
): Promise<string[]> {
  try {
    await transform(metatype, value, type);
    return [];
  } catch (error) {
    if (!(error instanceof BadRequestException)) throw error;
    const { message } = error.getResponse() as { message: string[] };
    return message;
  }
}

/** Names of the properties that failed, from messages like "company must…". */
async function failedProperties(
  metatype: Metatype,
  value: unknown,
  type: ArgumentMetadata['type'] = 'body',
): Promise<string[]> {
  const messages = await errorsOf(metatype, value, type);
  return [...new Set(messages.map((message) => message.split(' ')[0]))];
}

const VALID_CREATE = {
  company: 'Acme',
  role: 'Backend Engineer',
  source: 'linkedin',
  appliedAt: '2026-12-03',
};

const create = (overrides: Record<string, unknown>) =>
  failedProperties(CreateApplicationDto, { ...VALID_CREATE, ...overrides });
const update = (body: unknown) => failedProperties(UpdateApplicationDto, body);

describe('Application DTOs with the real ValidationPipe', () => {
  describe('trimming', () => {
    it('trims company, role and contactName', async () => {
      const dto = (await transform(CreateApplicationDto, {
        ...VALID_CREATE,
        company: '  Acme  ',
        role: '\tBackend Engineer\n',
        contactName: ' Jane Doe ',
      })) as CreateApplicationDto;

      expect(dto).toBeInstanceOf(CreateApplicationDto);
      expect(dto.company).toBe('Acme');
      expect(dto.role).toBe('Backend Engineer');
      expect(dto.contactName).toBe('Jane Doe');
    });

    it.each(['company', 'role', 'contactName'])(
      'rejects a whitespace-only %s',
      async (field) => {
        await expect(create({ [field]: '   ' })).resolves.toEqual([field]);
      },
    );

    it('does not trim notes, and accepts empty notes', async () => {
      const dto = (await transform(CreateApplicationDto, {
        ...VALID_CREATE,
        notes: '  keep my spaces  ',
      })) as CreateApplicationDto;
      expect(dto.notes).toBe('  keep my spaces  ');
      await expect(create({ notes: '' })).resolves.toEqual([]);
    });
  });

  describe('null and omitted values', () => {
    it('rejects {"company": null} with a 400, never a TypeError', async () => {
      await expect(
        transform(CreateApplicationDto, { ...VALID_CREATE, company: null }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(create({ company: null })).resolves.toEqual(['company']);
    });

    it.each(['company', 'role', 'source', 'appliedAt'])(
      'rejects null in the required field %s (POST and PATCH)',
      async (field) => {
        await expect(create({ [field]: null })).resolves.toEqual([field]);
        await expect(update({ [field]: null })).resolves.toEqual([field]);
      },
    );

    it.each([
      'followUpAt',
      'contactName',
      'contactUrl',
      'salaryExpectation',
      'salaryCurrency',
      'notes',
    ])(
      'accepts null in the nullable field %s (POST and PATCH)',
      async (field) => {
        await expect(create({ [field]: null })).resolves.toEqual([]);
        await expect(update({ [field]: null })).resolves.toEqual([]);
        const dto = (await transform(UpdateApplicationDto, {
          [field]: null,
        })) as Record<string, unknown>;
        expect(dto[field]).toBeNull();
      },
    );

    it('requires company, role, source and appliedAt on POST', async () => {
      await expect(failedProperties(CreateApplicationDto, {})).resolves.toEqual(
        ['company', 'role', 'source', 'appliedAt'],
      );
    });

    it('accepts a POST without status; rejects status null or unknown', async () => {
      await expect(create({})).resolves.toEqual([]);
      await expect(create({ status: 'offer' })).resolves.toEqual([]);
      await expect(create({ status: null })).resolves.toEqual(['status']);
      await expect(create({ status: 'hired' })).resolves.toEqual(['status']);
      await expect(update({ status: null })).resolves.toEqual(['status']);
    });

    it('keeps the inherited status validators in PATCH, where status is redeclared for Swagger', async () => {
      await expect(update({ status: 'offer' })).resolves.toEqual([]);
      await expect(update({ status: 'hired' })).resolves.toEqual(['status']);
      await expect(update({ status: 'Offer' })).resolves.toEqual(['status']);
    });

    it('rejects an unknown source', async () => {
      await expect(create({ source: 'LinkedIn' })).resolves.toEqual(['source']);
    });
  });

  describe('calendar dates', () => {
    it.each(['2026-12-31', '2028-02-29', '0100-01-01', '9999-12-31'])(
      'accepts %s and keeps it as a string, never a Date',
      async (date) => {
        const dto = (await transform(CreateApplicationDto, {
          ...VALID_CREATE,
          appliedAt: date,
          followUpAt: date,
        })) as CreateApplicationDto;
        expect(dto.appliedAt).toBe(date);
        expect(dto.followUpAt).toBe(date);
      },
    );

    it.each([
      '2026-12-03T10:00:00Z',
      '2026-12-03 10:00',
      '2026-02-30',
      '2027-02-29',
      '0099-12-31',
      '26-12-03',
      '2026-1-3',
      '20261203',
    ])('rejects %s', async (date) => {
      await expect(create({ appliedAt: date })).resolves.toEqual(['appliedAt']);
      await expect(create({ followUpAt: date })).resolves.toEqual([
        'followUpAt',
      ]);
    });

    it('rejects a date sent as a number', async () => {
      await expect(create({ appliedAt: 20261203 })).resolves.toEqual([
        'appliedAt',
      ]);
    });
  });

  describe('salary', () => {
    it.each(['0', '0.01', '0.1', '85000.5', '9999999999', '9999999999.99'])(
      'accepts the amount %p',
      async (amount) => {
        await expect(
          create({ salaryExpectation: amount, salaryCurrency: 'USD' }),
        ).resolves.toEqual([]);
      },
    );

    it.each([
      85000,
      '1.234',
      '12345678901',
      '01',
      '-1',
      '1.',
      '.5',
      '1e3',
      ' 1',
    ])('rejects the amount %p', async (amount) => {
      await expect(
        create({ salaryExpectation: amount, salaryCurrency: 'USD' }),
      ).resolves.toEqual(['salaryExpectation']);
    });

    it('accepts a null amount', async () => {
      await expect(create({ salaryExpectation: null })).resolves.toEqual([]);
    });

    it.each(['usd', 'US', 'USDT', 'U$D'])(
      'rejects the currency %p',
      async (currency) => {
        await expect(create({ salaryCurrency: currency })).resolves.toEqual([
          'salaryCurrency',
        ]);
      },
    );
  });

  describe('contactUrl', () => {
    it('accepts http and https URLs', async () => {
      await expect(
        create({ contactUrl: 'https://www.linkedin.com/in/jane-doe' }),
      ).resolves.toEqual([]);
      await expect(
        create({ contactUrl: 'http://example.com/jobs?id=1' }),
      ).resolves.toEqual([]);
    });

    it.each([
      'ftp://example.com/file',
      'http://localhost:3000',
      'example.com',
      'not a url',
    ])('rejects %p', async (url) => {
      await expect(create({ contactUrl: url })).resolves.toEqual([
        'contactUrl',
      ]);
    });
  });

  describe('UTF-16 lengths', () => {
    const emoji = '😀';

    it('contactName: 100 emojis (200 units) pass, 101 fail', async () => {
      await expect(create({ contactName: emoji.repeat(100) })).resolves.toEqual(
        [],
      );
      await expect(create({ contactName: emoji.repeat(101) })).resolves.toEqual(
        ['contactName'],
      );
    });

    it('company and role: 200 units pass, 201 fail', async () => {
      await expect(
        create({ company: 'c'.repeat(200), role: emoji.repeat(100) }),
      ).resolves.toEqual([]);
      await expect(
        create({ company: 'c'.repeat(201), role: `${emoji.repeat(100)}r` }),
      ).resolves.toEqual(['company', 'role']);
    });

    it('contactUrl: 2048 units pass, 2049 fail', async () => {
      const prefix = 'https://example.com/';
      const url = (length: number) =>
        prefix + 'a'.repeat(length - prefix.length);
      expect(url(2048)).toHaveLength(2048);

      await expect(create({ contactUrl: url(2048) })).resolves.toEqual([]);
      await expect(create({ contactUrl: url(2049) })).resolves.toEqual([
        'contactUrl',
      ]);
    });

    it('notes: 10 000 units pass, 10 001 fail', async () => {
      await expect(create({ notes: 'n'.repeat(10_000) })).resolves.toEqual([]);
      await expect(create({ notes: 'n'.repeat(10_001) })).resolves.toEqual([
        'notes',
      ]);
      await expect(
        create({ notes: `${emoji.repeat(5_000)}n` }),
      ).resolves.toEqual(['notes']);
    });

    it('reports the limit in UTF-16 code units', async () => {
      await expect(
        errorsOf(CreateApplicationDto, {
          ...VALID_CREATE,
          company: 'c'.repeat(201),
        }),
      ).resolves.toEqual(['company must be at most 200 UTF-16 code units']);
    });
  });

  describe('unknown fields', () => {
    it('rejects them on POST and PATCH', async () => {
      await expect(
        errorsOf(CreateApplicationDto, { ...VALID_CREATE, salary: 1 }),
      ).resolves.toEqual(['property salary should not exist']);
      await expect(errorsOf(UpdateApplicationDto, { id: 5 })).resolves.toEqual([
        'property id should not exist',
      ]);
    });
  });

  describe('PATCH body', () => {
    it('lets {} and a missing body through the pipe (the service rejects them)', async () => {
      await expect(update({})).resolves.toEqual([]);
      await expect(update(undefined)).resolves.toEqual([]);
    });

    it('validates only the fields that are present', async () => {
      await expect(update({ notes: 'call back' })).resolves.toEqual([]);
      await expect(update({ appliedAt: '2026-02-30' })).resolves.toEqual([
        'appliedAt',
      ]);
      await expect(update({ company: '  ' })).resolves.toEqual(['company']);
    });

    it('returns an UpdateApplicationDto that keeps null and leaves omitted keys undefined', async () => {
      const dto = (await transform(UpdateApplicationDto, {
        followUpAt: null,
        status: 'interview',
      })) as UpdateApplicationDto;

      expect(dto).toBeInstanceOf(UpdateApplicationDto);
      expect(dto.followUpAt).toBeNull();
      expect(dto.status).toBe('interview');
      expect(dto.company).toBeUndefined();
    });
  });

  describe('id route parameter', () => {
    const id = (value: string) =>
      failedProperties(ApplicationIdParamDto, { id: value }, 'param');

    it.each(['abc', '0', '-1', '007', '1.5', '1e3', '2147483648', '', ' 1'])(
      'rejects %p',
      async (value) => {
        await expect(id(value)).resolves.toEqual(['id']);
      },
    );

    it.each([
      ['1', 1],
      ['42', 42],
      ['2147483647', 2147483647],
    ])('converts %p to the number %p', async (value, expected) => {
      const dto = (await transform(
        ApplicationIdParamDto,
        { id: value },
        'param',
      )) as ApplicationIdParamDto;
      expect(dto.id).toBe(expected);
    });
  });

  describe('list query', () => {
    const query = (value: Record<string, unknown>) =>
      errorsOf(ListApplicationsQueryDto, value, 'query');

    it('accepts no filter and a valid status', async () => {
      await expect(query({})).resolves.toEqual([]);
      await expect(query({ status: 'offer' })).resolves.toEqual([]);
    });

    it.each([
      ['an empty status', { status: '' }],
      ['a repeated status', { status: ['applied', 'offer'] }],
      ['an unknown status', { status: 'hired' }],
    ])('rejects %s', async (_case, value) => {
      await expect(
        failedProperties(ListApplicationsQueryDto, value, 'query'),
      ).resolves.toEqual(['status']);
    });

    it('rejects an unknown parameter', async () => {
      await expect(query({ sort: 'company' })).resolves.toEqual([
        'property sort should not exist',
      ]);
    });
  });
});

describe('toApplicationResponse', () => {
  const createdAt = new Date('2026-12-04T05:58:24.377Z');
  const row = (overrides: Partial<Record<keyof Application, unknown>>) =>
    ({
      id: 1,
      company: 'Acme',
      role: 'Backend Engineer',
      source: 'linkedin',
      status: 'applied',
      appliedAt: '2026-12-03',
      followUpAt: null,
      contactName: null,
      contactUrl: null,
      salaryExpectation: null,
      salaryCurrency: null,
      notes: null,
      createdAt,
      updatedAt: createdAt,
      ...overrides,
    }) as unknown as Application;

  it('returns every key, with null for empty nullable fields', () => {
    expect(toApplicationResponse(row({}))).toEqual({
      id: 1,
      company: 'Acme',
      role: 'Backend Engineer',
      source: 'linkedin',
      status: 'applied',
      appliedAt: '2026-12-03',
      followUpAt: null,
      contactName: null,
      contactUrl: null,
      salaryExpectation: null,
      salaryCurrency: null,
      notes: null,
      createdAt: '2026-12-04T05:58:24.377Z',
      updatedAt: '2026-12-04T05:58:24.377Z',
    });
  });

  it.each([
    [85000.5, '85000.50'],
    [0, '0.00'],
    [0.1, '0.10'],
    [9999999999.99, '9999999999.99'],
  ])('formats the amount %p as %p', (amount, expected) => {
    expect(
      toApplicationResponse(
        row({ salaryExpectation: amount, salaryCurrency: 'USD' }),
      ).salaryExpectation,
    ).toBe(expected);
  });
});
