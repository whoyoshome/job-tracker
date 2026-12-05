# Job Tracker

A full-stack application to track job applications: companies, roles, where
each opening was found, application status, follow-up dates, contacts, salary
expectations and notes.

It is also a learning project for SQL Server 2022, Sequelize, Docker Compose,
Express (directly, not only through NestJS), SvelteKit and Jenkins. The work is
split into steps, each delivered as one pull request and numbered "PR 1",
"PR 2", ... in the [roadmap](docs/ROADMAP.md).

## Current status

The backend for applications is in place:

- **PR 1 (API foundation):** the SQL Server setup, the database connection,
  the migration that creates the `applications` table, and `GET /health`.
- **PR 2a (calendar dates):** SQL Server `DATE` values keep their calendar day
  in any time zone of the Node.js process.
- **PR 2b (Applications API):** the Sequelize model and the REST endpoints to
  create, list, read, update and delete applications (see
  [Applications API](#applications-api)), with unit tests and E2E tests
  against a dedicated test database.
- **PR 2.5 (Express fundamentals):** [`apps/express-lab`](apps/express-lab),
  a small, independent Express 5 service with an in-memory version of part
  of the Applications API, used to learn Express directly and compare it with
  NestJS. It is a learning exercise, not part of the application.

There is no frontend yet, and the API has no authentication or pagination.
See the [roadmap](docs/ROADMAP.md) for the next steps.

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
| Express lab | Express 5 directly; `node:test` and Supertest |
| Planned | SvelteKit, TypeScript and Tailwind CSS (web); Jenkins (CI) |

## Repository layout

```
apps/api/                    NestJS API (own package.json and Dockerfile)
  src/app.setup.ts           Validation pipe, error filter and Swagger, shared
                             by main.ts and the E2E tests
  src/applications/          /applications: model, DTOs, service, controller
  src/common/                Shared pieces: database error filter, error
                             response schema, validation helpers
  src/config/                Validated environment configuration
  src/database/              Sequelize provider and migrations:
    migrator.ts                builds the Umzug migrator (shared code)
    migrate.ts                 command-line entry point (npm run db:migrate*)
    migrations/                one file per migration
  src/health/                GET /health
  test/                      E2E tests:
    health.e2e-spec.ts         GET /health against a real SQL Server
    applications.e2e-spec.ts   the Applications API against job_tracker_test
    applications-unavailable.e2e-spec.ts
                               the Applications API with SQL Server unreachable
    e2e-global-setup.ts        migrates job_tracker_test before the API suite
    e2e-setup.ts               points every API E2E test at job_tracker_test
    e2e-database.ts            guards that tests only clean job_tracker_test
    calendar-date.tz-spec.ts   SQL Server DATE values, run once per time zone
    run-timezone-tests.mts     runs that suite in each time zone
apps/express-lab/            Express 5 learning lab, independent of the API
                             (own package.json; see its README)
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

## Applications API

REST endpoints to manage job applications. Requests and responses are JSON.
The interactive documentation (Swagger UI) at `http://localhost:3000/docs`
describes the same contract and can send requests. The API has no
authentication yet.

| Method and path | Success | Errors |
| --- | --- | --- |
| `POST /applications` | `201` and the created application | `400`, `500`, `503` |
| `GET /applications` | `200` and `{ "items": [...] }` | `400`, `500`, `503` |
| `GET /applications?status=<status>` | `200`, only applications with that status | `400`, `500`, `503` |
| `GET /applications/{id}` | `200` and the application | `400`, `404`, `500`, `503` |
| `PATCH /applications/{id}` | `200` and the updated application | `400`, `404`, `500`, `503` |
| `DELETE /applications/{id}` | `204`, empty body | `400`, `404`, `500`, `503` |

- **`id`** is a positive integer from 1 to 2147483647 (the range of the `INT`
  column), written without sign, leading zeros, decimals or exponent: `abc`,
  `0`, `-1`, `007`, `1.5`, `1e3` and `2147483648` return `400`.
- **The list** returns every application, ordered by `appliedAt` (newest
  first), then by `id` (highest first), so applications on the same day are
  listed newest first. There is no pagination. The only query parameter is
  `status`; an empty, repeated or unknown value, or any other parameter,
  returns `400`.
- **Request bodies** must be sent with `Content-Type: application/json`. A
  body sent with another content type is not read: the request is handled as
  if it had no body and fails with `400`. Unknown fields are rejected with `400`
  (`property <name> should not exist`).

### Fields

| Field | Type | On create (`POST`) | Rules |
| --- | --- | --- | --- |
| `company` | string | Required | Leading and trailing whitespace is removed; must not be empty after that; at most 200 UTF-16 code units |
| `role` | string | Required | Same rules as `company` |
| `source` | string | Required | `linkedin`, `getonboard` or `other` |
| `status` | string | Optional; `applied` when omitted | `applied`, `screening`, `interview`, `offer`, `rejected` or `withdrawn`. `null` is rejected |
| `appliedAt` | string | Required | Calendar date, see below |
| `followUpAt` | string or `null` | Optional | Calendar date, see below |
| `contactName` | string or `null` | Optional | Trimmed like `company`; must not be empty after trimming; at most 200 UTF-16 code units |
| `contactUrl` | string or `null` | Optional | An `http` or `https` URL including the protocol; at most 2048 UTF-16 code units |
| `salaryExpectation` | string or `null` | Optional | Decimal string, see below. Requires `salaryCurrency` |
| `salaryCurrency` | string or `null` | Optional | Three uppercase letters, the ISO 4217 format (for example `USD`, `COP`, `CLP`). The code itself is not checked against the ISO list |
| `notes` | string or `null` | Optional | Kept exactly as sent (not trimmed); at most 10,000 UTF-16 code units |

Responses always contain every field above, plus `id`, `createdAt` and
`updatedAt`. A nullable field that has no value is returned as `null`, never
omitted.

- **Lengths** are counted in UTF-16 code units, the unit SQL Server's
  `NVARCHAR` counts. Most characters count as one; an emoji such as 😀 counts
  as two, so `company` accepts at most 100 of them.
- **Calendar dates** (`appliedAt`, `followUpAt`) are strings in the format
  `YYYY-MM-DD`, from `0100-01-01` to `9999-12-31`. They must be real days
  (`2026-02-30` is rejected; `2028-02-29` is accepted) and must not include a
  time (`2026-12-03T10:00:00Z` is rejected). They are returned exactly as
  sent, in any time zone of the server; see
  [Calendar dates](docs/sql-server-notes.md#calendar-dates-date).
- **`salaryExpectation`** is a JSON string, not a number, so no precision is
  lost in JavaScript: from `"0"` to `"9999999999.99"`, with up to two decimals
  and no sign, leading zeros, thousands separators or exponent. A JSON number
  such as `85000` is rejected. Responses always use exactly two decimals: `"0.1"`
  is returned as `"0.10"`, `"85000"` as `"85000.00"`.
- **An amount needs a currency.** When an application has a
  `salaryExpectation`, it must also have a `salaryCurrency`; otherwise the
  request fails with `400` and the message
  `salaryCurrency is required when salaryExpectation is set`. A currency
  without an amount is allowed. On `PATCH` the rule applies to the
  application as it would be after the change (see below).
- **`createdAt` and `updatedAt`** are ISO 8601 instants in UTC with
  milliseconds, set by the API. `updatedAt` changes when a `PATCH` changes
  at least one value.

### Create: `POST /applications`

Only `company`, `role`, `source` and `appliedAt` are required:

```http
POST /applications
Content-Type: application/json

{
  "company": "Acme",
  "role": "Backend Engineer",
  "source": "linkedin",
  "appliedAt": "2026-12-03",
  "salaryExpectation": "85000",
  "salaryCurrency": "USD"
}
```

```http
HTTP/1.1 201 Created

{
  "id": 1,
  "company": "Acme",
  "role": "Backend Engineer",
  "source": "linkedin",
  "status": "applied",
  "appliedAt": "2026-12-03",
  "followUpAt": null,
  "contactName": null,
  "contactUrl": null,
  "salaryExpectation": "85000.00",
  "salaryCurrency": "USD",
  "notes": null,
  "createdAt": "2026-12-04T05:58:24.377Z",
  "updatedAt": "2026-12-04T05:58:24.377Z"
}
```

Any optional field except `status` can be omitted or sent as `null`; both
store no value. An omitted `status` stores `applied`, and `null` is rejected.

### Update: `PATCH /applications/{id}`

`PATCH` changes only the fields in the body:

- **An omitted field keeps its current value.** This includes `status`.
- **`null` clears a nullable field** (`followUpAt`, `contactName`,
  `contactUrl`, `salaryExpectation`, `salaryCurrency`, `notes`). `null` in
  `company`, `role`, `source`, `status` or `appliedAt` returns `400`.
- **The body must contain at least one field.** `{}` returns `400` with the
  message `At least one field must be provided to update an application`,
  also when the `id` does not exist.
- **The amount rule is checked on the result.** Setting an amount on an
  application without a currency, or clearing the currency of an application
  that has an amount, returns `400` and changes nothing. To change both, send
  both: `{ "salaryExpectation": "90000", "salaryCurrency": "EUR" }`. Clearing
  only the amount (`{ "salaryExpectation": null }`) keeps the currency.
- Every field has the same validation rules as on create.

```http
PATCH /applications/1
Content-Type: application/json

{ "status": "interview", "followUpAt": "2026-12-10" }
```

The response is `200` with the whole updated application, in the same shape as
the create response.

### Errors

Error responses have this shape:

| Status | When | Body |
| --- | --- | --- |
| `400` | Validation failed, or a business rule was broken | `{ "message": ["..."], "error": "Bad Request", "statusCode": 400 }`, one message per failed rule (a field can have several) |
| `400` | The body is not valid JSON | `{ "message": "<parser message>", "error": "Bad Request", "statusCode": 400 }`: here `message` is a single string |
| `404` | No application has that `id` | `{ "message": "Application 42 not found", "error": "Not Found", "statusCode": 404 }` |
| `503` | The database was unavailable: SQL Server could not be reached or refused the login, or the connection broke or timed out during the query | `{ "message": "Database unavailable", "error": "Service Unavailable", "statusCode": 503 }` |
| `500` | Any other error, including any other database error | `{ "statusCode": 500, "message": "Internal server error" }` |

For example, a `POST` with an unknown `source` and a lowercase currency:

```json
{
  "message": [
    "source must be one of the following values: linkedin, getonboard, other",
    "salaryCurrency must match /^[A-Z]{3}$/ regular expression"
  ],
  "error": "Bad Request",
  "statusCode": 400
}
```

- **A `503` on a write does not mean the write failed.** When the connection
  breaks or a query times out, SQL Server may already have committed the
  change. A `POST` that returned `503` may have created the application:
  list the applications before sending it again, or a duplicate may be
  created. Repeating a `PATCH` or a `DELETE` has the same effect as sending
  it once; a repeated `DELETE` returns `404` if the first one was applied. See
  [Database errors](docs/sql-server-notes.md#database-errors-503-and-500).
- **`500` responses carry no detail.** When the cause is a database error,
  the API log has a one-line summary of it (error name, driver code, SQL
  Server error number and message), without the SQL text or its parameters.
  Some SQL Server error messages quote a value themselves; see
  [Database errors](docs/sql-server-notes.md#database-errors-503-and-500).

## Tests and code quality

From `apps/api`:

```powershell
npm test                 # unit tests, no database needed
npm run test:e2e         # all E2E tests, need SQL Server (see below)
npm run typecheck
npm run lint
npm run format:check
```

The unit tests need neither Docker nor a database. The E2E tests run against
the real SQL Server and use two databases:

| Suite | Command | Database | What it writes |
| --- | --- | --- | --- |
| API | `npm run test:e2e:api` | `job_tracker_test`, always, whatever `.env` says | Applies pending migrations; creates and deletes applications, and empties the `applications` table before each Applications API test |
| Calendar dates | `npm run test:e2e:timezones` | The `.env` database (`DB_NAME`, normally `job_tracker`) | Nothing: global temporary tables in `tempdb`, inside transactions that are always rolled back |

Your development data in `job_tracker` is therefore never modified by the
tests.

The Express lab has its own commands and tests, which need no database; see
[its README](apps/express-lab/README.md#commands).

### Before the first E2E run

Run these commands from the repository root, where `docker-compose.yml` is.

1. Start the database and wait for `db-init` to show `Exited (0)`:

   ```powershell
   docker compose up -d mssql db-init
   docker compose ps -a
   ```

2. Create the test database **once**. The `db-init` service creates the
   database named in `DB_NAME`, so the command sets
   `DB_NAME=job_tracker_test` for that one run only:

   PowerShell (it restores your previous `DB_NAME`, or removes it if it was
   not set, even when the command fails):

   ```powershell
   $previous = $env:DB_NAME; $env:DB_NAME = 'job_tracker_test'; try { docker compose run --rm -T db-init; if ($LASTEXITCODE -ne 0) { throw "db-init failed with exit code $LASTEXITCODE" } } finally { if ($null -eq $previous) { Remove-Item Env:DB_NAME -ErrorAction SilentlyContinue } else { $env:DB_NAME = $previous } }
   ```

   Bash (the variable exists only for that command):

   ```bash
   DB_NAME=job_tracker_test docker compose run --rm -T db-init
   ```

   Like any `db-init` run, it does nothing if the database already exists.
   There is no need to migrate `job_tracker_test` by hand: the API suite does
   it (see below).

3. Make sure the `.env` database (`job_tracker`) exists, which the first
   `docker compose up` already did. The calendar date suite connects to it.

**Never leave `DB_NAME=job_tracker_test` set**, neither in your shell session
nor in `.env`. If it stays set, `docker compose up`, the API on the host and
`npm run db:migrate` all use the test database, and the next API E2E run
deletes whatever you stored there. The tests cannot detect this mistake,
because they are, correctly, connected to `job_tracker_test`.

### What the E2E commands do

`npm run test:e2e` runs two suites, one after the other; the calendar date
suite only runs after the API suite passes.

1. **API** (`npm run test:e2e:api`):
   - **Always builds first** (`npm run build`), because the migrations run
     from the compiled `dist/` folder.
   - **Migrates `job_tracker_test`** before any test, with the compiled
     migration CLI (`node dist/database/migrate.js up`, Jest's
     `globalSetup`). Migrations already applied are skipped.
   - **Points every test at `job_tracker_test`** by setting `DB_NAME` for the
     test process, so the `.env` value does not matter.
   - **Refuses to touch any other database.** Before its tests, the file
     that writes data checks that the connection really is
     `job_tracker_test`, and the
     cleanup before each test runs `DELETE FROM dbo.applications` only after
     checking the database name in the same statement.
   - Runs the HTTP requests against the real Nest application: `/health`,
     the whole Applications API (validation, errors, ordering, amounts,
     dates, `PATCH` rules) and, with SQL Server unreachable on purpose, the
     `503` responses.
   - Runs with `NODE_ENV=test` (set by Jest) and one test file at a time
     (`maxWorkers: 1`), because the files share the same tables.
2. **Calendar dates** (`npm run test:e2e:timezones`): reads and writes SQL
   Server `DATE` values through Sequelize and checks that each one keeps its
   calendar day. A Node process cannot change its own time zone, so a launcher
   runs the suite in a separate process for each of `America/Bogota`,
   `America/Santiago` and `UTC` (the container's zone), with `TZ` set in its
   environment. Before each run it checks, with an independent `node -p`, that
   the zone was really applied, and it ends with a PASS/FAIL line per zone. It
   adds about 5 seconds. It needs no migrations; see
   [Calendar dates](docs/sql-server-notes.md#calendar-dates-date).

Things to keep in mind:

- **Run one E2E run at a time.** `maxWorkers: 1` keeps the files of one run
  in sequence, but two runs started together (for example from the IDE and
  from a terminal) would clean and write the same table at the same time and
  fail unpredictably.
- **Use `npm run test:e2e:api`, not `jest` directly.** Before migrating, the
  setup checks that `dist/` has the same migration files as `src/`, which
  catches a migration added or removed since the last build, but not one that
  was edited. Only the script, which always builds, guarantees an up-to-date
  `dist/`.
- **`npm run build` deletes and recreates `dist/`** (`deleteOutDir` in
  `nest-cli.json`). If the API is running from `dist/` at the same time
  (`npm run start:dev` or `npm start`), the running API may be affected;
  restart it if it stops responding.

To filter the API tests, pass Jest arguments to `test:e2e:api`, for example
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
- **`E2E setup: migrating job_tracker_test failed` from
  `npm run test:e2e:api`:** the migration output printed above the message
  gives the reason. Usually SQL Server is not running
  (`docker compose up -d mssql`), or `job_tracker_test` was never created:
  SQL Server then reports `Login failed for user 'sa'.` (see the
  `Login failed` item above). Create it with the command in
  [Before the first E2E run](#before-the-first-e2e-run).
- **`E2E setup: dist is out of date` or `migrate.js not found`:** `jest` was
  run directly after a migration was added or removed, or before any build.
  Use `npm run test:e2e:api`, which builds first.
- **`Time zone not applied` from `npm run test:e2e`:** the launcher asked for a
  time zone and the Node process resolved another one. Node silently falls
  back to UTC when the zone name is invalid or its time zone data is missing
  (for example a Node build without full ICU). Use an official Node.js build.
- **Port already in use:** another process uses the port. Stop it, or change
  `MSSQL_PORT` or `API_PORT` in `.env`.

More detail on the SQL Server decisions (types, collations, dates, local vs
production configuration) is in
[docs/sql-server-notes.md](docs/sql-server-notes.md).
