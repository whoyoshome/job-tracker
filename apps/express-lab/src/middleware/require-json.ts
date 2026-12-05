import type { RequestHandler } from 'express';
import { HttpError } from '../http-error';

/**
 * Route-level middleware: answers 415 unless the request declares a JSON
 * body. `express.json()` silently skips other content types and leaves
 * `req.body` undefined, so without this check a text/plain body would reach
 * the validation as "no body" (what the NestJS API does: 400).
 *
 * `req.is()` sees a body only when the request declares one with
 * `Content-Length` (even `0`) or `Transfer-Encoding`. Without either, it
 * returns null whatever the Content-Type says, so such a POST is a 415 too.
 * With `Content-Length: 0` and a JSON Content-Type, `express.json()` sets
 * `req.body` to `{}` and the validation answers 400.
 */
export const requireJson: RequestHandler = (req, _res, next) => {
  if (req.is('application/json')) {
    next();
  } else {
    next(new HttpError(415, 'Content-Type must be application/json'));
  }
};
