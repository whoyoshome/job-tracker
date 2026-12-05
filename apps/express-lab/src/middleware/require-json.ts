import type { RequestHandler } from 'express';
import { HttpError } from '../http-error';

/**
 * Route-level middleware: answers 415 unless the request body is declared as
 * JSON. `express.json()` silently skips other content types and leaves
 * `req.body` undefined, so without this check a text/plain body would reach
 * the validation as "no body" (what the NestJS API does: 400).
 * `req.is()` returns null when the request has no body at all, so an empty
 * POST is a 415 too.
 */
export const requireJson: RequestHandler = (req, _res, next) => {
  if (req.is('application/json')) {
    next();
  } else {
    next(new HttpError(415, 'Content-Type must be application/json'));
  }
};
