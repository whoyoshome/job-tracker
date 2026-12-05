import { STATUS_CODES } from 'node:http';

/** The error body of the NestJS API, built by hand: `{ message, error, statusCode }`. */
export interface ErrorBody {
  message: string | string[];
  error: string;
  statusCode: number;
}

/**
 * An error with an HTTP status, thrown by route handlers and middleware.
 *
 * Express has no exception classes of its own (NestJS has `HttpException`).
 * Its default error handler only reads the `status` (or `statusCode`)
 * property of whatever was thrown, which is why the status lives there.
 */
export class HttpError extends Error {
  readonly status: number;
  readonly bodyMessage: string | string[];

  constructor(status: number, message: string | string[]) {
    super(Array.isArray(message) ? message.join('; ') : message);
    if (!Number.isInteger(status) || status < 400 || status > 599) {
      throw new RangeError(`HttpError status must be 400-599, got ${status}`);
    }
    this.name = 'HttpError';
    this.status = status;
    this.bodyMessage = Array.isArray(message) ? [...message] : message;
  }

  toBody(): ErrorBody {
    return {
      message: this.bodyMessage,
      error: STATUS_CODES[this.status] ?? 'Error',
      statusCode: this.status,
    };
  }
}
