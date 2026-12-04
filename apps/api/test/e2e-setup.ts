/**
 * Jest setupFiles: runs in every test file before its imports, so the real
 * AppConfigModule reads DB_NAME=job_tracker_test (process.env takes
 * precedence over .env).
 *
 * This only directs the connection; it does not protect anything. The
 * guards live in e2e-database.ts. Import nothing but e2e-database.ts here.
 */
import { E2E_DB_NAME } from './e2e-database';

process.env.DB_NAME = E2E_DB_NAME;
