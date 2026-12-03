import { Logger } from '@nestjs/common';
import type { QueryInterface, Sequelize } from 'sequelize';
import { SequelizeStorage, Umzug, type MigrationFn } from 'umzug';

/** Signature every migration file exports as `up` and `down`. */
export type Migration = MigrationFn<QueryInterface>;

/**
 * Builds the Umzug migrator. Migrations are the compiled files in
 * `dist/database/migrations`, applied in file-name order; the names of the
 * applied ones are recorded in the `SequelizeMeta` table (the same table and
 * format sequelize-cli uses).
 */
export function createMigrator(sequelize: Sequelize): Umzug<QueryInterface> {
  const logger = new Logger('Migrator');

  return new Umzug({
    migrations: { glob: ['migrations/*.js', { cwd: __dirname }] },
    context: sequelize.getQueryInterface(),
    storage: new SequelizeStorage({ sequelize }),
    logger: {
      info: (message) => logger.log(message),
      warn: (message) => logger.warn(message),
      error: (message) => logger.error(message),
      debug: (message) => logger.debug(message),
    },
  });
}
