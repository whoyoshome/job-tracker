import express, { type Express } from 'express';
import type { InMemoryApplicationStore } from './applications/in-memory-store';
import { applicationsRouter } from './applications/router';
import { errorHandler } from './middleware/error-handler';
import { notFound } from './middleware/not-found';
import { requestId } from './middleware/request-id';
import { requestLogger, type LogLine } from './middleware/request-logger';

export interface AppDeps {
  log: LogLine;
  store: InMemoryApplicationStore;
}

/**
 * Builds the Express application without listening on a port. Tests pass the
 * app to Supertest; `server.ts` is the only place that calls `listen()`.
 *
 * Middleware runs in the order it is registered here, and dependencies are
 * passed in by hand: there is no DI container.
 */
export function createApp({ log, store }: AppDeps): Express {
  const app = express();

  // Express sends `X-Powered-By: Express` by default; NestJS keeps it.
  app.disable('x-powered-by');

  // requestId first, so every later middleware and handler can read the id.
  // The logger reads it on 'finish', after the response, so these two lines
  // would also work in the opposite order.
  app.use(requestId);
  app.use(requestLogger(log));

  // Parses JSON bodies for every route, as NestJS does. Other content types
  // are skipped and leave req.body undefined. 100kb is the default limit,
  // written out so it is visible.
  app.use(express.json({ limit: '100kb' }));

  app.use('/applications', applicationsRouter(store));

  // After every route: only requests that nothing answered reach it.
  app.use(notFound);
  // Always last. Errors from any earlier middleware or route land here,
  // including body-parser's and notFound's.
  app.use(errorHandler(log));

  return app;
}
