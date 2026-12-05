import express, { type Express } from 'express';
import { requestId } from './middleware/request-id';
import { requestLogger, type LogLine } from './middleware/request-logger';

export interface AppDeps {
  log: LogLine;
}

/**
 * Builds the Express application without listening on a port. Tests pass the
 * app to Supertest; `server.ts` is the only place that calls `listen()`.
 *
 * Middleware runs in the order it is registered here, and dependencies are
 * passed in by hand: there is no DI container.
 */
export function createApp({ log }: AppDeps): Express {
  const app = express();

  // Express sends `X-Powered-By: Express` by default; NestJS keeps it.
  app.disable('x-powered-by');

  // requestId first, so every later middleware and handler can read the id.
  // The logger reads it on 'finish', after the response, so these two lines
  // would also work in the opposite order.
  app.use(requestId);
  app.use(requestLogger(log));

  return app;
}
