import {
  type ArgumentsHost,
  Catch,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { ConnectionError, DatabaseError } from 'sequelize';

/**
 * Codes of the driver error (`DatabaseError.parent.code`) that mean the
 * database was unavailable while a query was running. The list only grows
 * with evidence (decision D4); any other code is treated as a bug (500).
 */
export const UNAVAILABLE_DATABASE_CODES: ReadonlySet<string> = new Set([
  'ETIMEOUT',
  'ECLOSE',
  'EINVALIDSTATE',
  'ECONNRESET',
]);

type SequelizeError = ConnectionError | DatabaseError;

/**
 * Maps Sequelize errors to HTTP responses:
 * - database unavailable → 503 "Database unavailable", logged as a warning;
 * - any other database error → the same 500 body as any unhandled error
 *   (decision D6), logged once by BaseExceptionFilter.
 *
 * Only a safe summary (name, driver code, SQL Server error number and
 * message) is logged: never the SQL text or the parameter values, which may
 * contain personal data.
 */
@Catch(ConnectionError, DatabaseError)
export class DatabaseExceptionFilter extends BaseExceptionFilter {
  private readonly logger = new Logger(DatabaseExceptionFilter.name);

  override catch(exception: SequelizeError, host: ArgumentsHost): void {
    const summary = summarizeDatabaseError(exception);
    if (isDatabaseUnavailable(exception)) {
      this.logger.warn(summary);
      return super.catch(
        new ServiceUnavailableException('Database unavailable'),
        host,
      );
    }
    // D6: one 500 body; BaseExceptionFilter logs it once through 'ExceptionsHandler'.
    return super.catch(new Error(summary), host);
  }
}

function isDatabaseUnavailable(exception: SequelizeError): boolean {
  if (exception instanceof ConnectionError) return true;
  const code = readParentCode(exception);
  return code !== undefined && UNAVAILABLE_DATABASE_CODES.has(code);
}

/**
 * `parent` is typed as Error but is checked at runtime, so a malformed error
 * can never make the filter itself throw.
 */
function readParent(exception: SequelizeError): object | undefined {
  const parent: unknown = exception.parent;
  return typeof parent === 'object' && parent !== null ? parent : undefined;
}

function readParentCode(exception: SequelizeError): string | undefined {
  const parent = readParent(exception);
  return parent && 'code' in parent && typeof parent.code === 'string'
    ? parent.code
    : undefined;
}

function readParentNumber(exception: SequelizeError): number | undefined {
  const parent = readParent(exception);
  return parent && 'number' in parent && typeof parent.number === 'number'
    ? parent.number
    : undefined;
}

/**
 * Format: `${name} code=${code} number=${number}: ${message}`, e.g.
 * "SequelizeDatabaseError code=EREQUEST number=547: The INSERT statement…".
 */
function summarizeDatabaseError(exception: SequelizeError): string {
  const code = readParentCode(exception);
  const number = readParentNumber(exception);
  return `${exception.name} code=${code} number=${number}: ${exception.message}`;
}
