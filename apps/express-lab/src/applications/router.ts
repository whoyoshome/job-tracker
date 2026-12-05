import { Router } from 'express';
import { HttpError } from '../http-error';
import { requireJson } from '../middleware/require-json';
import { applicationNotFoundMessage } from './application';
import type { InMemoryApplicationStore } from './in-memory-store';
import { parseId, parseListQuery, validateCreate } from './validation';

/**
 * The reduced /applications CRUD. Handlers are async: in Express 5 a thrown
 * error or a rejected promise reaches the error handler without try/catch or
 * next(err).
 */
export function applicationsRouter(store: InMemoryApplicationStore): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const status = parseListQuery(req.query);
    res.json({ items: await store.list(status) });
  });

  router.get('/:id', async (req, res) => {
    const id = parseId(req.params.id);
    const application = await store.findById(id);
    if (application === undefined) {
      throw new HttpError(404, applicationNotFoundMessage(id));
    }
    res.json(application);
  });

  router.post('/', requireJson, async (req, res) => {
    const input = validateCreate(req.body);
    res.status(201).json(await store.create(input));
  });

  router.delete('/:id', async (req, res) => {
    const id = parseId(req.params.id);
    if (!(await store.delete(id))) {
      throw new HttpError(404, applicationNotFoundMessage(id));
    }
    res.status(204).end();
  });

  return router;
}
