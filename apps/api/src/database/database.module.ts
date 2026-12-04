import { Module, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Sequelize } from 'sequelize';
import type { EnvironmentVariables } from '../config/env.validation';
import { buildSequelizeOptions } from './sequelize-options';

/**
 * Exposes a single Sequelize instance through Nest's dependency injection.
 * The Sequelize class itself is the injection token, so consumers simply
 * declare `constructor(private readonly sequelize: Sequelize)`.
 *
 * Creating the instance does not open a connection: the pool connects on the
 * first query. The API therefore starts even when SQL Server is down, and
 * GET /health can report that with a 503.
 */
@Module({
  providers: [
    {
      provide: Sequelize,
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>) =>
        new Sequelize(
          buildSequelizeOptions({
            DB_HOST: config.get('DB_HOST', { infer: true }),
            DB_PORT: config.get('DB_PORT', { infer: true }),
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
    },
  ],
  exports: [Sequelize],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(private readonly sequelize: Sequelize) {}

  /** Closes the connection pool when the application stops. */
  async onApplicationShutdown(): Promise<void> {
    await this.sequelize.close();
  }
}
