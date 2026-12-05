import type {
  Application,
  ApplicationStatus,
  NewApplication,
} from './application';

/**
 * DIDACTIC SIMPLIFICATION, not a database. Rows live in a Map inside one
 * Node.js process: they are lost on restart, there is no persistence, no
 * transactions and nothing is shared between processes.
 *
 * The methods are async on purpose, so the route handlers await them as they
 * would await a real database, and Express 5's handling of rejected promises
 * applies to them.
 */
export class InMemoryApplicationStore {
  readonly #rows = new Map<number, Application>();
  #nextId = 1;

  /** Same order as the API: appliedAt DESC, then id DESC. */
  async list(status?: ApplicationStatus): Promise<Application[]> {
    return [...this.#rows.values()]
      .filter((row) => status === undefined || row.status === status)
      .sort((a, b) => b.appliedAt.localeCompare(a.appliedAt) || b.id - a.id)
      .map((row) => ({ ...row }));
  }

  async findById(id: number): Promise<Application | undefined> {
    const row = this.#rows.get(id);
    return row === undefined ? undefined : { ...row };
  }

  async create(input: NewApplication): Promise<Application> {
    const now = new Date().toISOString();
    const row: Application = {
      id: this.#nextId++,
      company: input.company,
      role: input.role,
      source: input.source,
      status: input.status,
      appliedAt: input.appliedAt,
      createdAt: now,
      updatedAt: now,
    };
    this.#rows.set(row.id, row);
    return { ...row };
  }

  /** Returns false when there was no row with that id. */
  async delete(id: number): Promise<boolean> {
    return this.#rows.delete(id);
  }
}
