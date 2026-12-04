# Job Tracker

A full-stack application to track job applications: companies, roles, where
each opening was found, application status, follow-up dates, contacts, salary
expectations and notes.

It is also a learning project for SQL Server 2022, Sequelize, Docker Compose,
Express (directly, not only through NestJS), SvelteKit and Jenkins. The work is
split into steps, each delivered as one pull request and numbered "PR 1",
"PR 2", ... in the [roadmap](docs/ROADMAP.md).

## Current status

PR 1 (API foundation) is in place: the SQL Server setup, the database
connection, the migration that creates the `applications` table, and
`GET /health`. There are no application endpoints and no frontend yet. PR 2
adds the Sequelize model and the REST endpoints for applications; see the
[roadmap](docs/ROADMAP.md) for the rest.

## Stack

| Area | Technology |
| --- | --- |
| API | Node.js 26, TypeScript (strict), NestJS 11 on Express 5 |
| Database | SQL Server 2022, Sequelize 6 with the Tedious driver |
| Migrations | Umzug 3 (versioned TypeScript migrations) |
| API docs | Swagger / OpenAPI at `/docs` |
| Tests | Jest and Supertest |
| Lint / format | Oxlint and Prettier |
| Infrastructure | Docker and Docker Compose |
| Planned | SvelteKit, TypeScript and Tailwind CSS (web); a standalone Express exercise; Jenkins (CI) |

## Repository layout

```
apps/api/                    NestJS API (own package.json and Dockerfile)
  src/config/                Validated environment configuration
  src/database/              Sequelize provider and migrations:
    migrator.ts                builds the Umzug migrator (shared code)
    migrate.ts                 command-line entry point (npm run db:migrate*)
    migrations/                one file per migration
  src/health/                GET /health
  test/                      E2E tests:
    health.e2e-spec.ts         GET /health against a real SQL Server
    calendar-date.tz-spec.ts   SQL Server DATE values, run once per time zone
    run-timezone-tests.mts     runs that suite in each time zone
apps/web/                    SvelteKit app (not implemented yet)
docker/mssql/                Database creation script
docs/                        Roadmap and SQL Server notes
docker-compose.yml           Services: mssql, db-init and api (see below)
```

## Prerequisites

- Node.js 26 (LTS) and npm, to run the API or the tests on the host.
- Docker Desktop (or Docker Engine with Compose v2).
- **At least 2 GB of memory available to Docker.** SQL Server does not start
  with less. With Docker Desktop on WSL 2, the limit is the `memory` setting
  under `[wsl2]` in `%UserProfile%\.wslconfig`; with the Hyper-V backend, it is
  in Settings → Resources.
- An x86-64 (amd64) machine: Microsoft publishes the SQL Server image for
  amd64 only.

The commands below are for PowerShell on Windows. In bash, use `cp` instead of
`Copy-Item` and `curl` instead of `curl.exe`.

## Configuration

Docker Compose runs three services:

- **`mssql`**: SQL Server 2022.
- **`db-init`**: a one-shot job that creates the application database.
- **`api`**: the NestJS API in a container.

The API can also run directly on your machine ("API on the host"), which is
handy for development. Both read settings from a `.env` file at the repository
root. Copy the example, then set `MSSQL_SA_PASSWORD`; every other value in the
example already works for local development:

```powershell
Copy-Item .env.example .env
```

`.env.example` sets `ACCEPT_EULA=Y`, which accepts the SQL Server Developer
edition license on your behalf when the container starts.

| Variable | Default in the code | Value in `.env.example` | Used by | Purpose |
| --- | --- | --- | --- | --- |
| `ACCEPT_EULA` | (required) | `Y` | `mssql` | Accepts the SQL Server license |
| `MSSQL_SA_PASSWORD` | (required) | (empty: set it) | `mssql`, `db-init`, `api` | `sa` password (rules below) |
| `MSSQL_PORT` | `1433` | `1433` | Compose port mapping, API on the host | Host port for SQL Server, bound to `127.0.0.1` |
| `NODE_ENV` | `development` | `development` | API on the host | `development`, `test` or `production` |
| `API_PORT` | `3000` | `3000` | API on the host, Compose port mapping | Port the API listens on when run on the host; host port Compose publishes the `api` container on |
| `DB_NAME` | `job_tracker` in Compose; required on the host | `job_tracker` | `db-init`, `api`, API on the host | Application database. 1–128 letters, digits or underscores |
| `DB_HOST` | (required) | `localhost` | API on the host | SQL Server host |
| `DB_PORT` | `1433` | `${MSSQL_PORT}` | API on the host | SQL Server port |
| `DB_USER` | (required) | `sa` | API on the host | Login (`sa` for local development only) |
| `DB_PASSWORD` | (required) | `${MSSQL_SA_PASSWORD}` | API on the host | Password for `DB_USER` |
| `DB_ENCRYPT` | `true` | `true` | API on the host | TLS for the database connection |
| `DB_TRUST_SERVER_CERTIFICATE` | `false` | `true` | API on the host | Accepts the container's self-signed certificate |

**SA password rules:**

- SQL Server requires at least 8 characters and three of: uppercase,
  lowercase, digits, symbols.
- **Do not use `$`.** Docker Compose and the API both treat `$` as the start of
  a variable reference, so `Abc$def1` would reach SQL Server as `Abc`.
- **Choose it before the first start.** SQL Server stores it in the
  `mssql_data` volume when the instance is first created; changing
  `MSSQL_SA_PASSWORD` later does not change it (see
  [Troubleshooting](#troubleshooting)).

How the values are read:

- The API validates its environment at startup and refuses to start when a
  value is missing or invalid. Booleans accept only `true` and `false`.
  `DB_TRUST_SERVER_CERTIFICATE=true` is rejected unless `NODE_ENV` is
  `development` or `test`.
- `${VAR}` references inside `.env` are expanded, which is how the host
  connection reuses `MSSQL_PORT` and `MSSQL_SA_PASSWORD`.
- Real environment variables take precedence over values in `.env`.
- The `api` container does not take its own settings from `.env`: they are
  fixed in the `api` service of [docker-compose.yml](docker-compose.yml). From
  `.env` it only uses `MSSQL_SA_PASSWORD`, `DB_NAME` and `API_PORT` (the host
  port it is published on).

`.env` is ignored by Git. Never commit it.

## First run with Docker Compose

```powershell
docker compose up -d --build
docker compose ps -a
```

Compose starts the services in order:

1. `mssql`. Its healthcheck logs in with `sqlcmd` and runs `SELECT 1`, so it
   reports healthy only once SQL Server accepts connections. Once the image
   is downloaded, this usually takes seconds; allow up to a minute on slower
   machines.
2. `db-init` waits for `mssql` to be healthy, creates the database named in
   `DB_NAME` if it does not exist, and exits. `docker compose ps -a` shows it
   as `Exited (0)` when it succeeded. It is safe to run again:
   `docker compose run --rm db-init`.
3. `api` starts only after `db-init` succeeded.

Then create the schema. Migrations never run on API startup:

```powershell
docker compose run --rm api npm run db:migrate
```

This applies the migration that creates the `applications` table, described
in [docs/sql-server-notes.md](docs/sql-server-notes.md#the-applications-table).

### Check that everything works

The examples use port 3000; replace it if you changed `API_PORT`.

```powershell
curl.exe -i http://localhost:3000/health
```

`200 {"status":"ok","checks":{"database":"up"}}` means the API is running and
SQL Server answered a query. When the database is unreachable or does not
answer within 2 seconds, the endpoint returns
`503 {"status":"error","checks":{"database":"down"}}` and the API logs a
warning starting with `Database check failed:` and the reason. Responses carry
`Cache-Control: no-store`. The check does not look at the schema: it returns
200 even before the migrations have run. See
[what /health guarantees](docs/sql-server-notes.md#connection-sequelize-and-tedious).

To inspect the schema, run `sqlcmd` inside the SQL Server container.
`docker-compose.yml` sets `SQLCMDPASSWORD` in the container from
`MSSQL_SA_PASSWORD`, so no password is typed, and `-C` accepts the self-signed
certificate. Replace `job_tracker` if you changed `DB_NAME`:

```powershell
docker compose exec mssql /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -d job_tracker -Q "SELECT name FROM sys.tables; SELECT name FROM sys.check_constraints;"
```

Any SQL client (VS Code with the MSSQL extension, SQL Server Management
Studio, DBeaver, ...) can also connect to `localhost`, on the port set in
`MSSQL_PORT`, with the `sa` login; accept the self-signed certificate.

The API documentation is served at `http://localhost:3000/docs`.

### Migrations

Inside the container (the image contains the compiled migrations):

```powershell
docker compose run --rm api npm run db:migrate            # apply pending
docker compose run --rm api npm run db:migrate:executed   # list applied
docker compose run --rm api npm run db:migrate:pending    # list pending
docker compose run --rm api npm run db:migrate:undo       # revert the last one
```

### Adding a migration

1. Create `apps/api/src/database/migrations/<YYYYMMDDHHMMSS>-<description>.ts`.
   Migrations run in file-name order, so the timestamp prefix sets the order.
2. Export `up` and `down`, both typed as `Migration` from `../migrator`. Each
   receives `{ context }`, where `context` is Sequelize's `QueryInterface`;
   `context.sequelize.query(...)` runs raw T-SQL.
3. Write the DDL in T-SQL, as
   [the first migration](apps/api/src/database/migrations/20261203000000-create-applications.ts)
   does, to control exact types and constraint names.
4. Wrap statements that must succeed together in
   `context.sequelize.transaction(...)`. The runner does not do this for you.
5. Name every constraint and index explicitly (see the
   [SQL Server notes](docs/sql-server-notes.md#constraint-names)).
6. **Build before running it.** Migrations run from the compiled `dist/`
   folder: run `npm run build` on the host, or `docker compose build api` for
   the container.

Never edit a migration that has already been applied: Umzug records applied
migrations by file name and will not run it again. Write a new migration, or
revert with `db:migrate:undo` while it exists only on your machine.

### Stop and reset

```powershell
docker compose down      # stop; data is kept in the mssql_data volume
docker compose down -v   # stop and delete all data, including the SA password
```

## Run the API on the host

Useful for fast reloads and debugging. Stop the `api` container first, because
it uses the same host port, then start only the database in Docker:

```powershell
docker compose stop api
docker compose up -d mssql db-init
docker compose ps -a
```

Wait until `db-init` shows `Exited (0)`, then, from `apps/api`:

```powershell
npm ci
npm run build
npm run db:migrate
npm run start:dev
```

`npm run build` comes first so that the migrations exist in `dist/` (see
[Adding a migration](#adding-a-migration)). On the host, the API reads the
repository-root `.env` (`DB_HOST=localhost`).

On the host, the API listens on all network interfaces (`0.0.0.0`), so other
machines on your network can reach it; the `api` container, by contrast, is
published on `127.0.0.1` only.

### Debug

```powershell
npm run start:debug
```

This starts the API in watch mode with the Node.js inspector on port 9229.
Attach with VS Code (**Run and Debug → Attach to Node Process**, or an
`attach` launch configuration on port 9229) or with Chrome at
`chrome://inspect`.

## Tests and code quality

From `apps/api`:

```powershell
npm test                 # unit tests, no database needed
npm run test:e2e         # all E2E tests, need SQL Server (see below)
npm run typecheck
npm run lint
npm run format:check
```

Before running the E2E tests, start the database
(`docker compose up -d mssql db-init`) and wait for `db-init` to show
`Exited (0)`. They connect to the database configured in `.env` (`DB_NAME`)
and run with `NODE_ENV=test` (set by Jest). They do not need the migrations
and write nothing to that database, so your local data stays untouched.

`npm run test:e2e` runs two suites, one after the other:

1. **API** (`npm run test:e2e:api`): starts the real Nest application, runs
   only `SELECT 1` and checks that `/health` returns 503 when the database is
   unreachable.
2. **Calendar dates** (`npm run test:e2e:timezones`): reads and writes SQL
   Server `DATE` values through Sequelize and checks that each one keeps its
   calendar day. A Node process cannot change its own time zone, so a launcher
   runs the suite in a separate process for each of `America/Bogota`,
   `America/Santiago` and `UTC` (the container's zone), with `TZ` set in its
   environment. Before each run it checks, with an independent `node -p`, that
   the zone was really applied, and it ends with a PASS/FAIL line per zone. It
   adds about 5 seconds. The tests work on global temporary tables in
   `tempdb`, created inside transactions that are always rolled back; see
   [Calendar dates](docs/sql-server-notes.md#calendar-dates-date).

The calendar date suite only runs after the API suite passes. To filter the
API tests, pass Jest arguments to `test:e2e:api`, for example
`npm run test:e2e:api -- -t "503"`. The launcher does not accept arguments:
`npm run test:e2e -- <args>` passes them to it and fails with a message
instead of ignoring them.

## Troubleshooting

- **`mssql` exits right after starting:** check `docker compose logs mssql`.
  The usual causes are a password that does not meet the policy, or less than
  2 GB of memory available to Docker.
- **`mssql` stays unhealthy and `db-init` and `api` never start, after you
  changed `MSSQL_SA_PASSWORD`:** the volume still holds the original password,
  so the healthcheck can no longer log in. Either restore the old value in
  `.env`, or delete the volume and its data with `docker compose down -v` and
  start again.
- **Logins fail even though the password looks right:** check that it contains
  no `$` (see [Configuration](#configuration)).
- **`db-init` failed:** read the `sqlcmd` error with
  `docker compose logs db-init`. An invalid `DB_NAME` is reported there.
- **`Login failed for user 'sa'.` from the API, `db:migrate` or the E2E tests,
  with the right password:** the database does not exist yet, usually because
  `db-init` has not finished. SQL Server reports a missing database as a login
  failure; `docker compose logs mssql` shows the real reason (`Failed to open
  the explicitly specified database`). Wait for `Exited (0)` in
  `docker compose ps -a`.
- **`/health` returns 503:** the API log line `Database check failed: ...`
  gives the reason (`docker compose logs api`, or the terminal when running on
  the host).
- **`Time zone not applied` from `npm run test:e2e`:** the launcher asked for a
  time zone and the Node process resolved another one. Node silently falls
  back to UTC when the zone name is invalid or its time zone data is missing
  (for example a Node build without full ICU). Use an official Node.js build.
- **Port already in use:** another process uses the port. Stop it, or change
  `MSSQL_PORT` or `API_PORT` in `.env`.

More detail on the SQL Server decisions (types, collations, dates, local vs
production configuration) is in
[docs/sql-server-notes.md](docs/sql-server-notes.md).
