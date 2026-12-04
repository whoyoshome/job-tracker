import { inspect } from 'node:util';
import { type ArgumentsHost, type HttpServer, Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import {
  ConnectionAcquireTimeoutError,
  ConnectionError,
  DatabaseError,
} from 'sequelize';
import { DatabaseExceptionFilter } from './database-exception.filter';

const SECRET_PARAMETER = 'SECRET-PERSONAL-VALUE';
const SQL_TEXT = 'INSERT INTO [applications] ([company]) VALUES (@0)';

/** A DatabaseError shaped like the ones Sequelize builds from Tedious. */
function databaseError(
  code: string | undefined,
  number: number | undefined,
  message = 'The INSERT statement conflicted with the CHECK constraint',
): DatabaseError {
  const parent = Object.assign(new Error(message), {
    code,
    number,
    sql: SQL_TEXT,
    parameters: { 0: SECRET_PARAMETER },
  });
  return new DatabaseError(parent);
}

const UNAVAILABLE_BODY = {
  statusCode: 503,
  message: 'Database unavailable',
  error: 'Service Unavailable',
};
const INTERNAL_ERROR_BODY = {
  statusCode: 500,
  message: 'Internal server error',
};

describe('DatabaseExceptionFilter', () => {
  const response = {};
  let reply: jest.Mock;
  let adapter: HttpServer;
  let host: ArgumentsHost;
  let filter: DatabaseExceptionFilter;
  let warn: jest.SpyInstance;
  let error: jest.SpyInstance;

  beforeEach(() => {
    reply = jest.fn();
    adapter = {
      reply,
      isHeadersSent: jest.fn().mockReturnValue(false),
      end: jest.fn(),
    } as unknown as HttpServer;
    host = {
      getArgByIndex: jest.fn().mockReturnValue(response),
    } as unknown as ArgumentsHost;
    filter = new DatabaseExceptionFilter(adapter);
    warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    error = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  /** Everything written to the logs, including error stacks. */
  function loggedText(): string {
    return [...warn.mock.calls, ...error.mock.calls]
      .flat()
      .map((value: unknown) => inspect(value, { depth: 5 }))
      .join('\n');
  }

  describe('responds 503 when the database is unavailable', () => {
    it.each([
      [
        'ConnectionError',
        new ConnectionError(new Error('connect ECONNREFUSED')),
      ],
      [
        'ConnectionAcquireTimeoutError',
        new ConnectionAcquireTimeoutError(new Error('Operation timeout')),
      ],
    ])('%s', (_name, exception) => {
      filter.catch(exception, host);

      expect(reply).toHaveBeenCalledWith(response, UNAVAILABLE_BODY, 503);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(error).not.toHaveBeenCalled();
    });

    it.each(['ETIMEOUT', 'ECLOSE', 'EINVALIDSTATE', 'ECONNRESET'])(
      'DatabaseError with driver code %s',
      (code) => {
        filter.catch(databaseError(code, undefined, 'Connection lost'), host);

        expect(reply).toHaveBeenCalledWith(response, UNAVAILABLE_BODY, 503);
        expect(warn).toHaveBeenCalledWith(
          `SequelizeDatabaseError code=${code} number=undefined: Connection lost`,
        );
        expect(error).not.toHaveBeenCalled();
      },
    );
  });

  describe('responds with the generic 500 body for any other database error', () => {
    it.each<[string, string | undefined, number | undefined]>([
      ['ESOCKET', 'ESOCKET', undefined],
      ['an unknown code', 'EUNKNOWN', undefined],
      ['no driver code', undefined, undefined],
      ['CHECK violation (547)', 'EREQUEST', 547],
      ['truncation (2628)', 'EREQUEST', 2628],
      ['NULL into NOT NULL (515)', 'EREQUEST', 515],
      ['session killed (596)', 'EREQUEST', 596],
      ['deadlock (1205)', 'EREQUEST', 1205],
    ])('%s', (_case, code, number) => {
      filter.catch(databaseError(code, number), host);

      expect(reply).toHaveBeenCalledWith(response, INTERNAL_ERROR_BODY, 500);
      expect(warn).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledTimes(1);
    });
  });

  it('delegates the 500 to BaseExceptionFilter with an Error whose message is the safe summary', () => {
    const delegate = jest.spyOn(BaseExceptionFilter.prototype, 'catch');

    filter.catch(databaseError('EREQUEST', 547), host);

    expect(delegate).toHaveBeenCalledTimes(1);
    const [delegated] = delegate.mock.calls[0];
    expect(delegated).toBeInstanceOf(Error);
    expect(delegated).not.toBeInstanceOf(DatabaseError);
    expect((delegated as Error).message).toBe(
      'SequelizeDatabaseError code=EREQUEST number=547: The INSERT statement conflicted with the CHECK constraint',
    );
  });

  it('returns exactly the body of any other unhandled error (D6)', () => {
    new BaseExceptionFilter(adapter).catch(new Error('a plain bug'), host);
    filter.catch(databaseError('EREQUEST', 547), host);

    expect(reply.mock.calls[0]).toEqual(reply.mock.calls[1]);
    expect(reply.mock.calls[1]).toEqual([response, INTERNAL_ERROR_BODY, 500]);
  });

  it.each<[string, string, number | undefined]>([
    ['a 500', 'EREQUEST', 547],
    ['a 503', 'ETIMEOUT', undefined],
  ])(
    'logs name, code, number and message but never the SQL or parameter values (%s)',
    (_case, code, number) => {
      filter.catch(databaseError(code, number), host);

      const logged = loggedText();
      expect(logged).toContain('SequelizeDatabaseError');
      expect(logged).toContain(`code=${code} number=${String(number)}`);
      expect(logged).toContain('The INSERT statement conflicted');
      expect(logged).not.toContain(SECRET_PARAMETER);
      expect(logged).not.toContain(SQL_TEXT);
      expect(logged).not.toContain('parameters');
    },
  );
});
