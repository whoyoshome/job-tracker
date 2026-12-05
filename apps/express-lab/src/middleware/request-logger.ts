import type { RequestHandler } from 'express';

export type LogLine = (line: string) => void;

/**
 * Writes one access log line per request. The middleware itself runs before
 * the route handler, so it cannot know the final status yet: it subscribes to
 * the response's `finish` event, emitted once the response has been handed to
 * the operating system. A request whose connection closes before the response
 * finishes emits no `finish` and is not logged.
 */
export function requestLogger(log: LogLine): RequestHandler {
  return (req, res, next) => {
    const started = performance.now();
    res.on('finish', () => {
      const ms = (performance.now() - started).toFixed(1);
      log(
        `${req.method} ${req.originalUrl} ${res.statusCode} ${ms}ms id=${String(res.locals.requestId)}`,
      );
    });
    next();
  };
}
