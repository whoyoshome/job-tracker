/**
 * Runs the calendar date suite (calendar-date.tz-spec.ts) once per time zone,
 * each in its own Node process with `TZ` set in its environment. A process
 * cannot change its own time zone from inside a test, so this is the only
 * way to check the same code in several zones.
 *
 * Before running Jest for a zone, an independent `node -p` probe checks that
 * the zone was applied: an invalid zone, or a Node build without time zone
 * data, silently falls back to UTC.
 *
 * Node runs this file directly by stripping its types, so it only uses
 * erasable TypeScript syntax.
 *
 * Usage: npm run test:e2e:timezones (also run by npm run test:e2e).
 */
import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ZONES = ['America/Bogota', 'America/Santiago', 'UTC'];
const PROBE_TIMEOUT_MS = 30_000;
const JEST_TIMEOUT_MS = 300_000;

interface ZoneResult {
  zone: string;
  resolved: string;
  jest: string;
  passed: boolean;
}

function main(): void {
  if (process.argv.length > 2) {
    process.stderr.write(
      'run-timezone-tests does not accept arguments. To filter the API E2E ' +
        'tests use `npm run test:e2e:api -- <args>`; to filter the time zone ' +
        'suite run `npx jest --config test/jest-timezones.json <args>` with ' +
        'TZ and CALENDAR_DATE_TEST_TZ set to the same zone.\n',
    );
    process.exitCode = 2;
    return;
  }

  const apiDir = fileURLToPath(new URL('..', import.meta.url));
  const jestBin = createRequire(import.meta.url).resolve('jest/bin/jest');
  const configPath = join(apiDir, 'test', 'jest-timezones.json');

  const results = ZONES.map((zone) =>
    runZone(zone, apiDir, jestBin, configPath),
  );

  process.stdout.write('\nCalendar date suite by time zone:\n');
  for (const result of results) {
    process.stdout.write(
      `  ${result.passed ? 'PASS' : 'FAIL'}  requested ${result.zone}, ` +
        `resolved ${result.resolved}, jest ${result.jest}\n`,
    );
  }

  if (results.some((result) => !result.passed)) {
    process.exitCode = 1;
  }
}

function runZone(
  zone: string,
  apiDir: string,
  jestBin: string,
  configPath: string,
): ZoneResult {
  const env = { ...process.env, TZ: zone, CALENDAR_DATE_TEST_TZ: zone };

  process.stdout.write(`\n=== Time zone ${zone} ===\n`);

  const probe = spawnSync(
    process.execPath,
    ['-p', 'Intl.DateTimeFormat().resolvedOptions().timeZone'],
    { env, encoding: 'utf8', timeout: PROBE_TIMEOUT_MS },
  );
  const resolved =
    probe.error || probe.status !== 0
      ? `probe failed (${describeExit(probe)})`
      : probe.stdout.trim();
  if (resolved !== zone) {
    process.stderr.write(
      `Time zone not applied: requested ${zone}, the process resolved ` +
        `${resolved}. Check the zone name and that Node has time zone data.\n`,
    );
    return { zone, resolved, jest: 'not run', passed: false };
  }

  const jest = spawnSync(
    process.execPath,
    [jestBin, '--config', configPath, '--runInBand'],
    { env, cwd: apiDir, stdio: 'inherit', timeout: JEST_TIMEOUT_MS },
  );

  return {
    zone,
    resolved,
    jest: describeExit(jest),
    passed: !jest.error && jest.status === 0,
  };
}

/** `status` is null when a signal or the timeout ended the child. */
function describeExit(result: SpawnSyncReturns<unknown>): string {
  if (result.error) {
    return `error: ${result.error.message}`;
  }
  if (result.status === null) {
    return `killed by ${result.signal ?? 'unknown signal'}`;
  }
  return `exit ${result.status}`;
}

main();
