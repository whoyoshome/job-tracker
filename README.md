# Job Tracker

A full-stack application to track job applications: companies, roles, where
each opening was found, application status, follow-up dates, contacts, salary
expectations and notes.

It is also a learning project for SvelteKit, Sequelize, SQL Server 2022,
Jenkins, Docker Compose and Express. The plan is in
[docs/ROADMAP.md](docs/ROADMAP.md).

## Stack

| Area | Technology |
| --- | --- |
| API | Node.js 26, TypeScript (strict), NestJS 11 on Express 5 |
| Database | SQL Server 2022, Sequelize 6 with the Tedious driver |
| Migrations | Umzug 3 (versioned TypeScript migrations, no `sync()`) |
| API docs | Swagger / OpenAPI at `/docs` |
| Tests | Jest and Supertest |
| Lint / format | Oxlint and Prettier |
| Infrastructure | Docker and Docker Compose |
| Web (planned) | SvelteKit, TypeScript and Tailwind CSS |

## Repository layout

```
apps/api/                    NestJS API (own package.json and Dockerfile)
  src/config/                Validated environment configuration
  src/database/              Sequelize provider, migration runner and migrations
  src/health/                GET /health
  test/                      E2E tests
apps/web/                    SvelteKit app (not implemented yet)
docker/mssql/                Database initialization script
docs/                        Roadmap and SQL Server notes
docker-compose.yml           SQL Server, database init and API services
```

## Prerequisites

- Node.js 26 (LTS) and npm, to run the API or the tests on the host.
- Docker Desktop (or Docker Engine with Compose v2).
- **At least 2 GB of memory available to Docker.** SQL Server does not start
  with less. On Docker Desktop with WSL 2 the limit is set in `.wslconfig`;
  with the Hyper-V backend, in Settings → Resources.
- An x86-64 (amd64) machine: Microsoft publishes the SQL Server image for
  amd64 only.

## Configuration

Copy the example file and set a password for the SQL Server `sa` login:

```sh
cp .env.example .env
```

| Variable | Used by | Purpose |
| --- | --- | --- |
| `ACCEPT_EULA` | `mssql` | Must be `Y` to accept the SQL Server license |
| `MSSQL_SA_PASSWORD` | `mssql`, `db-init`, `api` | `sa` password. SQL Server requires at least 8 characters and three of: uppercase, lowercase, digits, symbols. A weak password makes the container exit at startup |
| `MSSQL_PORT` | `mssql` | Host port for SQL Server (bound to `127.0.0.1`) |
| `NODE_ENV` | API | `development`, `test` or `production` |
| `API_PORT` | API | Port the API listens on, and the host port Compose publishes |
| `DB_NAME` | `db-init`, API | Application database, `job_tracker` by default |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` | API on the host | Connection used when the API or migrations run outside Docker |
| `DB_ENCRYPT` | API | TLS for the database connection (keep `true`) |
| `DB_TRUST_SERVER_CERTIFICATE` | API | Accepts the container's self-signed certificate. Rejected at startup unless `NODE_ENV` is `development` or `test` |

The API validates its environment at startup and refuses to start, listing
every problem, when a variable is missing or invalid. Inside Docker Compose the
`api` service sets its own connection values (`DB_HOST=mssql`, ...); the
`DB_*` values in `.env` are for running on the host.

`.env` is ignored by Git. Never commit it.

## Run with Docker Compose

```sh
docker compose up -d --build
```

Compose starts the services in order:

1. `mssql`: SQL Server 2022. Its healthcheck logs in with `sqlcmd` and runs
   `SELECT 1`, so it only reports healthy once SQL Server accepts connections,
   not merely when the process is running. The first start takes about
   30–60 seconds.
2. `db-init`: a one-shot job that waits for `mssql` to be healthy, creates the
   `job_tracker` database if it does not exist, and exits.
3. `api`: starts only after `db-init` finished successfully. It listens on
   <http://localhost:3000>.

Check the state of the services (`db-init` should show `Exited (0)`):

```sh
docker compose ps -a
docker compose logs db-init
```

### Create the database

SQL Server has no equivalent of PostgreSQL's `POSTGRES_DB`: the container only
creates the system databases. The `db-init` service runs
[docker/mssql/create-database.sql](docker/mssql/create-database.sql), which
uses `IF DB_ID(...) IS NULL CREATE DATABASE ...`, so it is safe to run as many
times as needed. To run it again by hand:

```sh
docker compose run --rm db-init
```

### Run the migrations

Migrations are never applied on API startup; run them explicitly. Inside the
container (the image already contains the compiled migrations):

```sh
docker compose run --rm api npm run db:migrate            # apply pending
docker compose run --rm api npm run db:migrate:executed   # list applied
docker compose run --rm api npm run db:migrate:pending    # list pending
docker compose run --rm api npm run db:migrate:undo       # revert the last one
```

After changing a migration, rebuild the image first with
`docker compose build api`.

### Check the database and the connection

```sh
curl -i http://localhost:3000/health
```

`200 {"status":"ok","checks":{"database":"up"}}` means the API is running and
SQL Server answered a query. When the database is unreachable or does not
answer within 2 seconds, the endpoint returns
`503 {"status":"error","checks":{"database":"down"}}`.

To inspect the schema with `sqlcmd` inside the SQL Server container (it reads
the password from the container's `SQLCMDPASSWORD`):

```sh
docker compose exec mssql /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -d job_tracker \
  -Q "SELECT name FROM sys.tables; SELECT name FROM sys.check_constraints;"
```

Any SQL client (Azure Data Studio, DBeaver, ...) can also connect to
`localhost,1433` with the `sa` login; accept the self-signed certificate.

The API documentation is served at <http://localhost:3000/docs>.

### Stop and reset

```sh
docker compose down      # stop; data is kept in the mssql_data volume
docker compose down -v   # stop and delete all data
```

## Run the API on the host

Useful for fast reloads and debugging. Start only the database in Docker:

```sh
docker compose up -d mssql db-init
cd apps/api
npm ci
npm run build
npm run db:migrate
npm run start:dev
```

On the host, the API reads the repository-root `.env` (`DB_HOST=localhost`).
Stop the `api` container first (`docker compose stop api`) or change
`API_PORT` if port 3000 is taken.

### Debug

```sh
npm run start:debug
```

This starts the API in watch mode with the Node.js inspector on port 9229.
Attach with VS Code (**Run and Debug → Attach to Node Process**, or an
`attach` launch configuration on port 9229) or with Chrome at
`chrome://inspect`.

## Tests and code quality

From `apps/api`:

```sh
npm test                 # unit tests
npm run test:e2e         # E2E tests (needs `docker compose up -d mssql db-init`)
npm run typecheck
npm run lint
npm run format:check
```

The E2E suite starts the real Nest application against SQL Server. It also
checks that `/health` returns 503 when the database is unreachable.

## Troubleshooting

- **`mssql` exits right after starting:** check `docker compose logs mssql`.
  The usual causes are a password that does not meet the policy, or less than
  2 GB of memory available to Docker.
- **`db-init` failed:** run `docker compose logs db-init`. It only starts after
  the `mssql` healthcheck passes, so a failure there usually means a wrong
  password.
- **Port already in use:** change `MSSQL_PORT` or `API_PORT` in `.env`.

More detail on the SQL Server decisions (types, collations, dates, local vs
production configuration) is in
[docs/sql-server-notes.md](docs/sql-server-notes.md).
