/**
 * Jest globalSetup: runs once, in Jest's main process, before any E2E test
 * file. It applies the migrations to the E2E database with the compiled
 * migration CLI (Umzug loads the compiled .js migrations from dist).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { E2E_DB_NAME } from './e2e-database';

/** apps/api, resolved from this file, never from the current directory. */
const apiDir = resolve(__dirname, '..');
const MIGRATE_SCRIPT = join('dist', 'database', 'migrate.js');
const MIGRATION_TIMEOUT_MS = 120_000;

const CREATE_DATABASE_HINT =
  `the database does not exist: create it once from the repository root with\n` +
  `      DB_NAME=${E2E_DB_NAME} docker compose run --rm -T db-init\n` +
  `    (PowerShell variant in the README, section "Tests and code quality")`;

function migrationNames(directory: string, extension: '.ts' | '.js'): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter(
      (file) =>
        file.endsWith(extension) &&
        !file.endsWith('.spec.ts') &&
        !file.endsWith('.d.ts'),
    )
    .map((file) => basename(file, extension))
    .sort();
}

/**
 * Detects migrations added or removed since the last build. It does not
 * detect an edited migration or an outdated migrate.js: only running the
 * suite with `npm run test:e2e:api`, which always builds, guarantees that.
 */
function assertDistIsUpToDate(): void {
  if (!existsSync(join(apiDir, MIGRATE_SCRIPT))) {
    throw new Error(
      `E2E setup: ${MIGRATE_SCRIPT} not found. Run \`npm run build\` first.`,
    );
  }
  const source = migrationNames(
    join(apiDir, 'src', 'database', 'migrations'),
    '.ts',
  );
  const compiled = migrationNames(
    join(apiDir, 'dist', 'database', 'migrations'),
    '.js',
  );
  if (source.join('\n') !== compiled.join('\n')) {
    throw new Error(
      `E2E setup: dist is out of date: run \`npm run build\`.\n` +
        `  src:  ${source.join(', ') || '(none)'}\n` +
        `  dist: ${compiled.join(', ') || '(none)'}`,
    );
  }
}

function migrateE2eDatabase(): void {
  const result = spawnSync(process.execPath, [MIGRATE_SCRIPT, 'up'], {
    cwd: apiDir,
    stdio: 'inherit',
    timeout: MIGRATION_TIMEOUT_MS,
    env: { ...process.env, DB_NAME: E2E_DB_NAME },
  });

  if (result.error || result.status !== 0) {
    const reason = result.error
      ? result.error.message
      : `exit code ${String(result.status)}${result.signal ? `, signal ${result.signal}` : ''}`;
    throw new Error(
      `E2E setup: migrating ${E2E_DB_NAME} failed (${reason}).\n` +
        `  Check the migration output above. Likely causes:\n` +
        `  - SQL Server is not running: docker compose up -d mssql\n` +
        `  - ${CREATE_DATABASE_HINT}\n` +
        `  - a migration failed: its error appears in the output above`,
    );
  }
}

export default function globalSetup(): void {
  assertDistIsUpToDate();
  migrateE2eDatabase();
}
