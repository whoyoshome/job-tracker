# Job Tracker

A full-stack application to track job applications: companies, roles, where
each opening was found, application status, follow-up dates, contacts, salary
expectations and notes.

It is also a learning project for SQL Server 2022, Sequelize, Docker Compose,
Express (directly, not only through NestJS), SvelteKit and Jenkins. The plan
is in [docs/ROADMAP.md](docs/ROADMAP.md).

## Current status

PR 1 (API foundation) is in place: the SQL Server setup, the database
connection, the migration that creates the `applications` table, and
`GET /health`. There are no application endpoints and no frontend yet; see the
[roadmap](docs/ROADMAP.md) for what comes next.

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
| Planned | SvelteKit, TypeScript and Tailwind CSS (web); Jenkins (CI) |

## Repository layout

```
apps/api/                    NestJS API (own package.json and Dockerfile)
  src/config/                Validated environment configuration
  src/database/              Sequelize provider, migration runner and migrations
  src/health/                GET /health
  test/                      E2E tests
apps/web/                    SvelteKit app (not implemented yet)
docker/mssql/                Database creation script
docs/                        Roadmap and SQL Server notes
docker-compose.yml           SQL Server, database creation and API services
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

Copy the example file, then set `MSSQL_SA_PASSWORD`. Every other value in
`.env.example` already works for local development.

```powershell
Copy-Item .env.example .env
```

| Variable | Default | Used by | Purpose |
| --- | --- | --- | --- |
| `ACCEPT_EULA` | (none) | `mssql` | Must be `Y` to accept the SQL Server license |
| `MSSQL_SA_PASSWORD` | (none) | `mssql`, `db-init`, `api` | `sa` password. At least 8 characters and three of: uppercase, lowercase, digits, symbols |
| `MSSQL_PORT` | `1433` | `mssql`, API on the host | Host port for SQL Server, bound to `127.0.0.1` |
| `NODE_ENV` | `development` | API on the host | `development`, `test` or `production` |
| `API_PORT` | `3000` | `api`, API on the host | Port the API listens on when run on the host; host port Compose publishes the container on |
| `DB_NAME` | `job_tracker` | `db-init`, API | Application database. Letters, digits and underscores only |
| `DB_HOST` | (required) | API on the host | `localhost` |
| `DB_PORT` | `1433` | API on the host | Set to `${MSSQL_PORT}` in `.env.example` |
| `DB_USER` | (required) | API on the host | `sa` (local development only) |
| `DB_PASSWORD` | (required) | API on the host | Set to `${MSSQL_SA_PASSWORD}` in `.env.example` |
| `DB_ENCRYPT` | `true` | API | TLS for the database connection |
| `DB_TRUST_SERVER_CERTIFICATE` | `false` | API | Accepts the container's self-signed certificate. `.env.example` sets it to `true` |

How the values are read:

- The API validates its environment at startup and refuses to start when a
  value is missing or invalid. Booleans accept only `true` and `false`.
- `DB_TRUST_SERVER_CERTIFICATE=true` is rejected unless `NODE_ENV` is
  `development` or `test`. This rule is checked after the per-variable rules,
  so it is reported once those pass.
- `${VAR}` references inside `.env` are expanded, which is how the host
  connection reuses `MSSQL_PORT` and `MSSQL_SA_PASSWORD`.
- Real environment variables take precedence over values in `.env`.
- Inside Docker Compose, the `api` service does not read `.env` for its own
  settings: `docker-compose.yml` sets `NODE_ENV=development`, the container
  port `3000`, `DB_HOST=mssql`, `DB_PORT=1433`, `DB_USER=sa`,
  `DB_PASSWORD` (from `MSSQL_SA_PASSWORD`), `DB_NAME` (from `.env`),
  `DB_ENCRYPT=true` and `DB_TRUST_SERVER_CERTIFICATE=true`. `API_PORT` in
  `.env` only chooses the host port it is published on.

**Choose the SA password before the first start.** SQL Server stores it in the
`mssql_data` volume when the instance is first created. Changing
`MSSQL_SA_PASSWORD` later does not change it (see
[Troubleshooting](#troubleshooting)).

`.env` is ignored by Git. Never commit it.

## First run with Docker Compose

```powershell
docker compose up -d --build
docker compose ps -a
```

Compose starts the services in order:

1. `mssql`: SQL Server 2022. Its healthcheck logs in with `sqlcmd` and runs
   `SELECT 1`, so it reports healthy only once SQL Server accepts connections,
   not merely when the process is running. Once the image is downloaded,
   this usually takes seconds; allow up to a minute on slower machines.
2. `db-init`: a one-shot job that waits for `mssql` to be healthy, creates the
   database named in `DB_NAME` if it does not exist, and exits. `docker compose
   ps -a` shows it as `Exited (0)` when it succeeded.
3. `api`: starts only after `db-init` succeeded. It listens on
   `http://localhost:3000` (the port set in `API_PORT`).

Then create the schema. Migrations never run on API startup:

```powershell
docker compose run --rm api npm run db:migrate
```

This applies the migration that creates the `applications` table, described
in [docs/sql-server-notes.md](docs/sql-server-notes.md#the-applications-table).

### Check that everything works

```powershell
curl.exe -i http://localhost:3000/health
```

`200 {"status":"ok","checks":{"database":"up"}}` means the API is running and
SQL Server answered a query. When the database is unreachable or does not
answer within 2 seconds, the endpoint returns
`503 {"status":"error","checks":{"database":"down"}}`. It is a readiness check
(can the API serve requests?), not a liveness check: an orchestrator should
stop routing traffic on a 503, not restart the API.

To inspect the schema, run `sqlcmd` inside the SQL Server container. It reads
the password from the container's `SQLCMDPASSWORD` variable, and `-C` accepts
the self-signed certificate. Replace `job_tracker` if you changed `DB_NAME`:

```powershell
docker compose exec mssql /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -d job_tracker -Q "SELECT name FROM sys.tables; SELECT name FROM sys.check_constraints;"
```

Any SQL client (Azure Data Studio, DBeaver, ...) can also connect to
`localhost`, on the port set in `MSSQL_PORT`, with the `sa` login; accept the
self-signed certificate.

The API documentation is served at `http://localhost:3000/docs`.

### Database creation

The SQL Server image only creates its system databases. The `db-init` service
runs [docker/mssql/create-database.sql](docker/mssql/create-database.sql),
which creates the database only if it does not exist, so it is safe to run
again:

```powershell
docker compose run --rm db-init
```

### Migrations

Inside the container (the image contains the compiled migrations):

```powershell
docker compose run --rm api npm run db:migrate            # apply pending
docker compose run --rm api npm run db:migrate:executed   # list applied
docker compose run --rm api npm run db:migrate:pending    # list pending
docker compose run --rm api npm run db:migrate:undo       # revert the last one
```

After adding a migration, rebuild the image with `docker compose build api`.

### Adding a migration

1. Create `apps/api/src/database/migrations/<YYYYMMDDHHMMSS>-<description>.ts`.
   Migrations run in file-name order, so the timestamp prefix sets the order.
2. Export `up` and `down`, both typed as `Migration` from `../migrator`.
3. Wrap statements that must succeed together in
   `queryInterface.sequelize.transaction(...)`, as
   [the first migration](apps/api/src/database/migrations/20261203000000-create-applications.ts)
   does. The runner does not do this for you.
4. Name every constraint and index explicitly (see the
   [SQL Server notes](docs/sql-server-notes.md#constraint-names)).
5. Build before running it: migrations run from the compiled `dist/` folder,
   both on the host (`npm run build`) and in Docker (`docker compose build api`).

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

`npm run build` comes first because migrations run from `dist/`. On the host,
the API reads the repository-root `.env` (`DB_HOST=localhost`).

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
npm run test:e2e         # E2E tests, need SQL Server (see below)
npm run typecheck
npm run lint
npm run format:check
```

The E2E suite starts the real Nest application. Before running it, start the
database (`docker compose up -d mssql db-init`) and wait for `db-init` to show
`Exited (0)`. It connects to the database configured in `.env` (`DB_NAME`),
runs only `SELECT 1` and writes no data, so it does not need the migrations
and leaves your local data untouched. It runs with `NODE_ENV=test` (set by
Jest). It also checks that `/health` returns 503 when the database is
unreachable.

## Troubleshooting

- **`mssql` exits right after starting:** check `docker compose logs mssql`.
  The usual causes are a password that does not meet the policy, or less than
  2 GB of memory available to Docker.
- **`mssql` stays unhealthy and `db-init` and `api` never start, after you
  changed `MSSQL_SA_PASSWORD`:** the volume still holds the original password,
  so the healthcheck can no longer log in. Either restore the old value in
  `.env`, or delete the volume and its data with `docker compose down -v` and
  start again.
- **`db-init` failed:** read the `sqlcmd` error with
  `docker compose logs db-init`. An invalid `DB_NAME` is reported there.
- **Port already in use:** another process uses the port. Stop it, or change
  `MSSQL_PORT` or `API_PORT` in `.env`.
- **The E2E tests or `db:migrate` cannot find the database:** `db-init` has not
  finished yet. Wait for `Exited (0)` in `docker compose ps -a`.

More detail on the SQL Server decisions (types, collations, dates, local vs
production configuration) is in
[docs/sql-server-notes.md](docs/sql-server-notes.md).
