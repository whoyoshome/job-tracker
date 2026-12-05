import type { RequestHandler } from 'express';
import { HttpError } from '../http-error';

/**
 * Registered after every route: a request gets here only when nothing before
 * it sent a response. It answers through the error handler, with the same
 * message NestJS uses: `Cannot GET /x` (method and original URL).
 */
export const notFound: RequestHandler = (req, _res, next) => {
  next(new HttpError(404, `Cannot ${req.method} ${req.originalUrl}`));
};
