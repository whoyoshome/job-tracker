import type { Options } from 'sequelize';
import type { EnvironmentVariables } from '../config/env.validation';
import { installCalendarDateParser } from './calendar-date';

export type DatabaseSettings = Pick<
  EnvironmentVariables,
  | 'DB_HOST'
  | 'DB_PORT'
  | 'DB_NAME'
  | 'DB_USER'
  | 'DB_PASSWORD'
  | 'DB_ENCRYPT'
  | 'DB_TRUST_SERVER_CERTIFICATE'
>;

/**
 * Sequelize options for SQL Server through the Tedious driver. Shared by the
 * Nest provider and the migration CLI so both connect the same way.
 *
 * It also installs the process-wide parser that reads SQL Server `DATE`
 * columns as calendar days (see calendar-date.ts). The API, the migration CLI
 * and the E2E tests create their instance as
 * `new Sequelize(buildSequelizeOptions(...))`, so the parser is in place
 * before that instance registers its type parsers.
 */
export function buildSequelizeOptions(settings: DatabaseSettings): Options {
  installCalendarDateParser();

  return {
    dialect: 'mssql',
    host: settings.DB_HOST,
    port: settings.DB_PORT,
    database: settings.DB_NAME,
    username: settings.DB_USER,
    password: settings.DB_PASSWORD,
    // Timestamps are written and read as UTC.
    timezone: '+00:00',
    // SQL logging stays off; it would print every query to stdout.
    logging: false,
    pool: {
      max: 5,
      min: 0,
      // Fail fast instead of queueing requests while the database is down.
      acquire: 10_000,
      idle: 10_000,
    },
    // Passed to Tedious as `config.options`.
    dialectOptions: {
      options: {
        encrypt: settings.DB_ENCRYPT,
        // Always set explicitly: Sequelize 6 defaults this to true for mssql
        // (lib/dialects/mssql/connection-manager.js), while Tedious defaults
        // to false. Leaving it unset would silently accept any certificate.
        trustServerCertificate: settings.DB_TRUST_SERVER_CERTIFICATE,
        // Tedious's default, stated explicitly: DATETIME2/DATETIME values
        // without an offset are interpreted as UTC, and DATE values are
        // returned at midnight UTC, which the calendar date parser relies on.
        useUTC: true,
        // Tedious defaults both to 15 s, longer than the pool's 10 s acquire
        // timeout. Keeping them shorter means a connection attempt or a query
        // against an unresponsive server fails and frees its pool slot
        // instead of outliving the request (or /health check) that started it.
        connectTimeout: 5_000,
        requestTimeout: 8_000,
      },
    },
  };
}
