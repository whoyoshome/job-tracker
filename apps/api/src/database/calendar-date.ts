import { DataTypes } from 'sequelize';

/** Sequelize version whose internals this module was verified against. */
const VERIFIED_SEQUELIZE_VERSION = '6.37.8';

/** TDS type id of SQL Server `DATE` values. */
const TDS_DATE_TYPE_ID = 40;

/**
 * Converts a SQL Server `DATE` value, as Tedious returns it, into its
 * calendar day (`YYYY-MM-DD`).
 *
 * With `useUTC: true` (see sequelize-options.ts) Tedious returns a `DATE` as a
 * JavaScript `Date` at midnight UTC of that day, so reading it back in UTC
 * gives the stored day regardless of the process time zone.
 */
export function parseCalendarDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/**
 * Makes Sequelize read SQL Server `DATE` columns as calendar days in every
 * process time zone.
 *
 * Sequelize 6 parses `DATE` with `moment(value).format('YYYY-MM-DD')`, which
 * formats in the local time zone: west of UTC (for example America/Bogota or
 * America/Santiago) every date is read as the previous day. The parser is
 * chosen by TDS type id from a store shared by the whole process, and it
 * applies to model queries and raw queries alike. Every new mssql connection
 * manager re-registers it from the static `parse` method of
 * `DataTypes.mssql.DATEONLY`, so the fix replaces that method on the class.
 *
 * The change is process-wide and idempotent. It must run before a Sequelize
 * instance is created; `buildSequelizeOptions()` calls it for that reason.
 * Writes are not patched: callers must pass calendar dates to Sequelize as
 * `YYYY-MM-DD` strings, never as `Date` objects, which are still shifted
 * (see docs/sql-server-notes.md).
 *
 * @throws Error when the Sequelize internals no longer have the expected
 *   shape, so the API fails at startup instead of returning shifted dates.
 */
export function installCalendarDateParser(): void {
  const dataTypes: unknown = DataTypes;
  if (!isObjectLike(dataTypes) || !('mssql' in dataTypes)) {
    unsupported('DataTypes.mssql is missing');
  }

  const mssql = dataTypes.mssql;
  if (!isObjectLike(mssql) || !('DATEONLY' in mssql)) {
    unsupported('DataTypes.mssql.DATEONLY is missing');
  }

  const dateOnly = mssql.DATEONLY;
  // refreshTypeParser only registers an own `parse` property.
  if (
    !isObjectLike(dateOnly) ||
    !Object.hasOwn(dateOnly, 'parse') ||
    !('parse' in dateOnly) ||
    typeof dateOnly.parse !== 'function'
  ) {
    unsupported('DataTypes.mssql.DATEONLY has no own static parse method');
  }

  if (
    !('types' in dateOnly) ||
    !isObjectLike(dateOnly.types) ||
    !('mssql' in dateOnly.types) ||
    !Array.isArray(dateOnly.types.mssql) ||
    !dateOnly.types.mssql.includes(TDS_DATE_TYPE_ID)
  ) {
    unsupported(
      `DataTypes.mssql.DATEONLY is not registered for TDS type ${TDS_DATE_TYPE_ID}`,
    );
  }

  // Assigning the same function again is a no-op, which makes this idempotent.
  dateOnly.parse = parseCalendarDate;
}

function isObjectLike(value: unknown): value is object {
  return (
    (typeof value === 'object' || typeof value === 'function') && value !== null
  );
}

function unsupported(reason: string): never {
  throw new Error(
    `Cannot install the SQL Server DATE parser: ${reason}. ` +
      `It was verified against sequelize ${VERIFIED_SEQUELIZE_VERSION}; ` +
      'after upgrading Sequelize, review src/database/calendar-date.ts and ' +
      'run npm run test:e2e:timezones.',
  );
}
