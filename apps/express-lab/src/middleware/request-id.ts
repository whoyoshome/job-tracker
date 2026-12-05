import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

/**
 * Gives every request a new id, shared with later middleware and handlers
 * through `res.locals` (state that lives for one request) and sent back to the
 * client in `X-Request-Id`. A client-supplied `X-Request-Id` is ignored: the
 * lab has no upstream proxy whose ids it could trust.
 */
export const requestId: RequestHandler = (_req, res, next) => {
  const id = randomUUID();
  res.locals.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
};
