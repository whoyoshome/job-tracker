import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Application } from './application.model';
import { ApplicationsService } from './applications.service';
import type { CreateApplicationDto } from './dto/create-application.dto';
import type { UpdateApplicationDto } from './dto/update-application.dto';

const EMPTY_UPDATE =
  'At least one field must be provided to update an application';
const CURRENCY_REQUIRED =
  'salaryCurrency is required when salaryExpectation is set';
const createdAt = new Date('2026-12-04T05:58:24.377Z');

type Row = Record<string, unknown> & {
  set: jest.Mock;
  save: jest.Mock;
};

/** A stand-in for a model instance: set() merges, save() resolves. */
function fakeRow(values: Record<string, unknown> = {}): Row {
  const row: Row = {
    id: 7,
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
    ...values,
    set: jest.fn((key: string | Record<string, unknown>, value?: unknown) => {
      if (typeof key === 'string') row[key] = value;
      else Object.assign(row, key);
      return row;
    }),
    save: jest.fn(() => Promise.resolve(row)),
  };
  return row;
}

/** Builds a DTO the way the ValidationPipe does: omitted keys are undefined. */
function updateDto(
  values: Partial<UpdateApplicationDto>,
): UpdateApplicationDto {
  return {
    company: undefined,
    role: undefined,
    source: undefined,
    status: undefined,
    appliedAt: undefined,
    followUpAt: undefined,
    contactName: undefined,
    contactUrl: undefined,
    salaryExpectation: undefined,
    salaryCurrency: undefined,
    notes: undefined,
    ...values,
  };
}

const VALID_CREATE = {
  company: 'Acme',
  role: 'Backend Engineer',
  source: 'linkedin',
  appliedAt: '2026-12-03',
} satisfies CreateApplicationDto;

describe('ApplicationsService', () => {
  let model: {
    create: jest.Mock;
    findAll: jest.Mock;
    findByPk: jest.Mock;
    destroy: jest.Mock;
  };
  let service: ApplicationsService;

  beforeEach(() => {
    model = {
      create: jest.fn(),
      findAll: jest.fn(),
      findByPk: jest.fn(),
      destroy: jest.fn(),
    };
    service = new ApplicationsService(model as unknown as typeof Application);
  });

  async function badRequestMessage(
    promise: Promise<unknown>,
  ): Promise<unknown> {
    const error: unknown = await promise.catch((e: unknown) => e);
    if (!(error instanceof BadRequestException)) {
      throw new Error('Expected a BadRequestException');
    }
    return (error.getResponse() as { message: unknown }).message;
  }

  describe('create', () => {
    it('creates the row and returns the response with every key', async () => {
      model.create.mockResolvedValue(fakeRow());

      await expect(service.create(VALID_CREATE)).resolves.toEqual({
        id: 7,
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

    it('leaves status undefined so the database DEFAULT applies', async () => {
      model.create.mockResolvedValue(fakeRow());

      await service.create(VALID_CREATE);

      const [payload] = model.create.mock.calls[0] as [Record<string, unknown>];
      expect(payload.status).toBeUndefined();
    });

    it('converts the amount to a number and formats it back with 2 decimals', async () => {
      model.create.mockResolvedValue(
        fakeRow({ salaryExpectation: 85000, salaryCurrency: 'USD' }),
      );

      const response = await service.create({
        ...VALID_CREATE,
        salaryExpectation: '85000',
        salaryCurrency: 'USD',
      });

      expect(model.create).toHaveBeenCalledWith(
        expect.objectContaining({
          salaryExpectation: 85000,
          salaryCurrency: 'USD',
        }),
      );
      expect(response.salaryExpectation).toBe('85000.00');
    });

    it('passes a null amount as null, never 0, when there is no currency', async () => {
      model.create.mockResolvedValue(fakeRow());

      await service.create({ ...VALID_CREATE, salaryExpectation: null });

      const [payload] = model.create.mock.calls[0] as [Record<string, unknown>];
      expect(payload.salaryExpectation).toBeNull();
    });

    it.each([undefined, null])(
      'rejects an amount without a currency (currency %p) before writing',
      async (currency) => {
        await expect(
          badRequestMessage(
            service.create({
              ...VALID_CREATE,
              salaryExpectation: '1000',
              salaryCurrency: currency,
            }),
          ),
        ).resolves.toEqual([CURRENCY_REQUIRED]);
        expect(model.create).not.toHaveBeenCalled();
      },
    );
  });

  describe('findAll', () => {
    it('lists every application, newest applied date first, then highest id', async () => {
      model.findAll.mockResolvedValue([fakeRow({ id: 2 }), fakeRow({ id: 1 })]);

      const response = await service.findAll({});

      expect(model.findAll).toHaveBeenCalledWith({
        where: {},
        order: [
          ['appliedAt', 'DESC'],
          ['id', 'DESC'],
        ],
      });
      expect(response.items.map((item) => item.id)).toEqual([2, 1]);
    });

    it('filters by status', async () => {
      model.findAll.mockResolvedValue([]);

      await expect(service.findAll({ status: 'offer' })).resolves.toEqual({
        items: [],
      });
      expect(model.findAll).toHaveBeenCalledWith(
        expect.objectContaining({ where: { status: 'offer' } }),
      );
    });
  });

  describe('not found', () => {
    it('GET throws 404 with the exact message', async () => {
      model.findByPk.mockResolvedValue(null);

      await expect(service.findOne(42)).rejects.toThrow(
        new NotFoundException('Application 42 not found'),
      );
      expect(model.findByPk).toHaveBeenCalledWith(42);
    });

    it('PATCH throws 404 with the exact message', async () => {
      model.findByPk.mockResolvedValue(null);

      await expect(
        service.update(42, updateDto({ notes: 'x' })),
      ).rejects.toThrow(new NotFoundException('Application 42 not found'));
    });

    it('DELETE throws 404 when destroy removes 0 rows', async () => {
      model.destroy.mockResolvedValue(0);

      await expect(service.remove(42)).rejects.toThrow(
        new NotFoundException('Application 42 not found'),
      );
      expect(model.destroy).toHaveBeenCalledWith({ where: { id: 42 } });
    });

    it('DELETE resolves when one row is removed', async () => {
      model.destroy.mockResolvedValue(1);

      await expect(service.remove(7)).resolves.toBeUndefined();
    });
  });

  describe('update', () => {
    it.each([
      ['an empty object', {}],
      ['a DTO whose values are all undefined', updateDto({})],
    ])(
      'rejects %s with 400 without querying the database',
      async (_case, dto) => {
        await expect(
          badRequestMessage(service.update(7, dto)),
        ).resolves.toEqual([EMPTY_UPDATE]);
        expect(model.findByPk).not.toHaveBeenCalled();
      },
    );

    it('sets only the defined keys and keeps explicit nulls', async () => {
      const row = fakeRow({ contactName: 'Jane Doe' });
      model.findByPk.mockResolvedValue(row);

      const response = await service.update(
        7,
        updateDto({ status: 'interview', contactName: null }),
      );

      expect(row.set).toHaveBeenCalledTimes(1);
      expect(row.set).toHaveBeenCalledWith({
        status: 'interview',
        contactName: null,
      });
      expect(row.save).toHaveBeenCalledTimes(1);
      expect(response).toMatchObject({
        status: 'interview',
        contactName: null,
        company: 'Acme',
      });
    });

    it('converts a new amount to a number when a currency exists', async () => {
      const row = fakeRow({ salaryCurrency: 'USD' });
      model.findByPk.mockResolvedValue(row);

      const response = await service.update(
        7,
        updateDto({ salaryExpectation: '85000.5' }),
      );

      expect(row.set).toHaveBeenCalledWith('salaryExpectation', 85000.5);
      expect(response.salaryExpectation).toBe('85000.50');
    });

    it('accepts amount and currency together on a row without currency', async () => {
      const row = fakeRow();
      model.findByPk.mockResolvedValue(row);

      const response = await service.update(
        7,
        updateDto({ salaryExpectation: '1000', salaryCurrency: 'EUR' }),
      );

      expect(response).toMatchObject({
        salaryExpectation: '1000.00',
        salaryCurrency: 'EUR',
      });
    });

    it.each([
      [
        'a new amount on a row without currency',
        {},
        { salaryExpectation: '1000' },
      ],
      [
        'removing the currency of a row with an amount',
        { salaryExpectation: 1000, salaryCurrency: 'USD' },
        { salaryCurrency: null },
      ],
      [
        'a new amount with a null currency',
        { salaryCurrency: 'USD' },
        { salaryExpectation: '1000', salaryCurrency: null },
      ],
    ])(
      'rejects %s with 400 and does not save',
      async (_case, stored, changes) => {
        const row = fakeRow(stored);
        model.findByPk.mockResolvedValue(row);

        await expect(
          badRequestMessage(service.update(7, updateDto(changes))),
        ).resolves.toEqual([CURRENCY_REQUIRED]);
        expect(row.save).not.toHaveBeenCalled();
      },
    );

    it('clears the amount with null, keeping the currency', async () => {
      const row = fakeRow({ salaryExpectation: 1000, salaryCurrency: 'USD' });
      model.findByPk.mockResolvedValue(row);

      const response = await service.update(
        7,
        updateDto({ salaryExpectation: null }),
      );

      expect(row.set).toHaveBeenCalledWith('salaryExpectation', null);
      expect(response).toMatchObject({
        salaryExpectation: null,
        salaryCurrency: 'USD',
      });
    });

    it('clears the amount and the currency together', async () => {
      const row = fakeRow({ salaryExpectation: 1000, salaryCurrency: 'USD' });
      model.findByPk.mockResolvedValue(row);

      const response = await service.update(
        7,
        updateDto({ salaryExpectation: null, salaryCurrency: null }),
      );

      expect(row.set).toHaveBeenCalledWith({ salaryCurrency: null });
      expect(row.set).toHaveBeenCalledWith('salaryExpectation', null);
      expect(response).toMatchObject({
        salaryExpectation: null,
        salaryCurrency: null,
      });
    });
  });
});
