import { Logger } from '@nestjs/common';
import type { Sequelize } from 'sequelize';
import { DATABASE_CHECK_TIMEOUT_MS, HealthService } from './health.service';

describe('HealthService', () => {
  let query: jest.Mock;
  let warn: jest.SpyInstance;
  let service: HealthService;

  beforeEach(() => {
    query = jest.fn();
    service = new HealthService({ query } as unknown as Sequelize);
    warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('reports the database as up when the query succeeds', async () => {
    query.mockResolvedValue([[{ '': 1 }], 1]);

    await expect(service.isDatabaseUp()).resolves.toBe(true);
    expect(query).toHaveBeenCalledWith('SELECT 1');
  });

  it('reports the database as down when the query fails', async () => {
    query.mockRejectedValue(new Error('Failed to connect to localhost:1433'));

    await expect(service.isDatabaseUp()).resolves.toBe(false);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('Failed to connect'),
    );
  });

  it('reports the database as down when the query does not answer in time', async () => {
    jest.useFakeTimers();
    query.mockReturnValue(new Promise(() => undefined));

    const result = service.isDatabaseUp();
    await jest.advanceTimersByTimeAsync(DATABASE_CHECK_TIMEOUT_MS);

    await expect(result).resolves.toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('timed out'));
  });
});
