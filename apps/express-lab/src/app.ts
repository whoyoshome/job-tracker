import express, { type Express } from 'express';

/**
 * Builds the Express application without listening on a port. Tests pass the
 * app to Supertest; `server.ts` is the only place that calls `listen()`.
 */
export function createApp(): Express {
  const app = express();

  // Express sends `X-Powered-By: Express` by default; NestJS keeps it.
  app.disable('x-powered-by');

  return app;
}
