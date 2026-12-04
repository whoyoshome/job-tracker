import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller';
import type { HealthService } from './health.service';

describe('HealthController', () => {
  const isDatabaseUp = jest.fn<Promise<boolean>, []>();
  const controller = new HealthController({
    isDatabaseUp,
  } as unknown as HealthService);

  it('returns ok when the database is up', async () => {
    isDatabaseUp.mockResolvedValue(true);

    await expect(controller.check()).resolves.toEqual({
      status: 'ok',
      checks: { database: 'up' },
    });
  });

  it('throws 503 with the check details when the database is down', async () => {
    isDatabaseUp.mockResolvedValue(false);

    const error: unknown = await controller.check().catch((e: unknown) => e);

    if (!(error instanceof ServiceUnavailableException)) {
      throw new Error('Expected a ServiceUnavailableException');
    }
    expect(error.getResponse()).toEqual({
      status: 'error',
      checks: { database: 'down' },
    });
  });
});
