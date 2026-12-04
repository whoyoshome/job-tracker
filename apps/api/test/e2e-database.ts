/**
 * The E2E database and the guards that protect every other database.
 *
 * Import restriction: this file is loaded by e2e-setup.ts before any test
 * file, so it may only import from 'sequelize'. Importing a module from src/
 * would load AppConfigModule, which reads the environment on import, before
 * DB_NAME points at the E2E database.
 */
import { QueryTypes, type Sequelize } from 'sequelize';

/** The only source of the E2E database name. */
export const E2E_DB_NAME = 'job_tracker_test';

// The name is embedded in SQL below, so it must stay a plain identifier.
if (!/^[a-z_]+$/.test(E2E_DB_NAME)) {
  throw new Error(`Invalid E2E database name: ${E2E_DB_NAME}`);
}

/**
 * Checks and deletes in a single statement on the same connection: the
 * DELETE runs only if the server reports that the connection is on the E2E
 * database; otherwise THROW aborts it without deleting anything.
 */
const CLEAR_APPLICATIONS_SQL = `IF DB_NAME() = N'${E2E_DB_NAME}' DELETE FROM dbo.applications;
ELSE THROW 50000, N'E2E cleanup refused: the connection is not ${E2E_DB_NAME}', 1;`;

/**
 * Fails unless the application's connection is on the E2E database. Call it
 * in beforeAll, right after app.init() and before any write: if it fails,
 * Jest skips every test in the block.
 */
export async function assertConnectedToE2eDatabase(
  sequelize: Sequelize,
): Promise<void> {
  const rows = await sequelize.query<{ name: string | null }>(
    'SELECT DB_NAME() AS name',
    { type: QueryTypes.SELECT },
  );
  const name = rows[0]?.name;
  if (name !== E2E_DB_NAME) {
    throw new Error(
      `E2E tests refused to run: connected to database "${String(name)}", expected "${E2E_DB_NAME}"`,
    );
  }
}

/** The only cleanup E2E tests may use. Call it in beforeEach. */
export async function clearApplications(sequelize: Sequelize): Promise<void> {
  await sequelize.query(CLEAR_APPLICATIONS_SQL);
}
