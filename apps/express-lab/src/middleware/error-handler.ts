import { STATUS_CODES } from 'node:http';
import type { ErrorRequestHandler } from 'express';
import { HttpError } from '../http-error';
import type { LogLine } from './request-logger';

/** NestJS's body for an unknown error; nothing about the error itself. */
const INTERNAL_ERROR_BODY = {
  statusCode: 500,
  message: 'Internal server error',
} as const;

/**
 * The centralized error handler. Express recognizes it by its four
 * parameters, so it must be registered last and must keep `next` even when
 * only one branch uses it.
 *
 * - HttpError: its status and body.
 * - Client errors raised by Express's own pieces (body-parser, the router)
 *   follow the http-errors convention: a 4xx `status`, and `expose: true`
 *   when the message is safe to send. Without `expose` the client gets only
 *   the status text.
 * - Anything else: a generic 500. The details go to the log, never to the
 *   response, whatever NODE_ENV says.
 */
export function errorHandler(log: LogLine): ErrorRequestHandler {
  return (err: unknown, req, res, next) => {
    if (res.headersSent) {
      // Too late to send a JSON error: Express's default handler closes the
      // connection so the client sees an incomplete response.
      next(err);
      return;
    }

    if (err instanceof HttpError) {
      res.status(err.status).json(err.toBody());
      return;
    }

    const status = clientErrorStatus(err);
    if (status !== undefined) {
      const message =
        isExposed(err) && typeof err.message === 'string'
          ? err.message
          : (STATUS_CODES[status] ?? 'Error');
      res.status(status).json(new HttpError(status, message).toBody());
      return;
    }

    log(
      `Unhandled error on ${req.method} ${req.originalUrl} id=${String(res.locals.requestId)}: ${describeError(err)}`,
    );
    res.status(500).json(INTERNAL_ERROR_BODY);
  };
}

function clientErrorStatus(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null || !('status' in err)) {
    return undefined;
  }
  const { status } = err;
  return typeof status === 'number' &&
    Number.isInteger(status) &&
    status >= 400 &&
    status <= 499
    ? status
    : undefined;
}

function isExposed(err: unknown): err is { expose: true; message: unknown } {
  return (
    typeof err === 'object' &&
    err !== null &&
    'expose' in err &&
    err.expose === true &&
    'message' in err
  );
}

/** For the log only. Values that are not Errors are not serialized. */
function describeError(err: unknown): string {
  if (err instanceof Error) {
    return err.stack ?? `${err.name}: ${err.message}`;
  }
  return `a non-Error value was thrown (${typeof err})`;
}
