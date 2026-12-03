import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Sequelize } from 'sequelize';
import { AppConfigModule } from '../config/app-config.module';
import { DatabaseModule } from './database.module';
import { createMigrator } from './migrator';

/**
 * Only the configuration and the database connection: the migration CLI
 * reuses the application's validated config and Sequelize provider, but none
 * of its HTTP modules.
 */
@Module({ imports: [AppConfigModule, DatabaseModule] })
class MigrationCliModule {}

/**
 * Migration CLI. Usage (after `npm run build`):
 *   node dist/database/migrate.js up | down | pending | executed
 */
async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(MigrationCliModule, {
    logger: ['log', 'error', 'warn'],
  });

  try {
    const succeeded = await createMigrator(app.get(Sequelize)).runAsCLI();
    if (!succeeded) {
      process.exitCode = 1;
    }
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  Logger.error(error, undefined, 'Migrator');
  process.exitCode = 1;
});
