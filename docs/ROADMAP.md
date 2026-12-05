# Roadmap

The project is built through small, independent pull requests. Each PR is
reviewed and approved on its own; work on the next PR starts only after the
previous one is approved.

The long-term functional vision is a tool to register companies and job
openings, their source, the status of each application, application and
follow-up dates, contacts and links, salary expectations and notes, with a
change history, a Kanban board and a dashboard with statistics. It guides
architecture decisions; it is not a commitment to build everything at once.

## PR 1 — API Foundation

Backend infrastructure, kept small so the technical decisions can be validated
early.

- Monorepo layout: `apps/api` (NestJS) and `apps/web` (placeholder).
- SQL Server 2022 in Docker Compose with a real healthcheck, a named volume and
  an idempotent database creation step.
- Sequelize 6 with the Tedious driver, wired into NestJS through a custom
  provider. No `sync()`: versioned migrations only.
- Initial migration for the `applications` table.
- `GET /health`, which checks the real database connection and returns `503`
  when SQL Server is unavailable.
- Setup documentation and SQL Server notes.

## PR 2a — Calendar dates

A fix split out of PR 2 so it can be reviewed on its own.

- SQL Server `DATE` values read as the same calendar day in any time zone of
  the Node.js process: Sequelize 6 formatted them in local time, so west of
  UTC they came back as the previous day.
- A startup check that fails if the Sequelize internals the fix relies on
  change.
- Calendar dates written as `'YYYY-MM-DD'` strings (documented here, enforced
  in PR 2b).
- Unit tests, and an E2E suite run in a separate process for
  `America/Bogota`, `America/Santiago` and `UTC`.
- Documentation in the [SQL Server notes](sql-server-notes.md#calendar-dates-date).

## PR 2b — Applications API

The second half of PR 2, after the calendar date fix (PR 2a).

- Sequelize model for `applications`.
- REST CRUD: create, list, filter by status, get by ID, update, delete.
- DTOs and validation.
- HTTP error handling.
- Swagger documentation.
- Unit tests and E2E tests against a real SQL Server, on a dedicated database
  (`job_tracker_test`) migrated with the compiled migration CLI. The test
  database is created once by hand (see the
  [README](../README.md#before-the-first-e2e-run)).
- Documentation of the API in the README and of the database behavior (amounts,
  timestamps, 503 and 500) in the [SQL Server notes](sql-server-notes.md).

## PR 2.5 — Express fundamentals

A small exercise with Express 5 used directly, without NestJS:
[`apps/express-lab`](../apps/express-lab/README.md).

- An independent package: its own dependencies, no code shared with
  `apps/api`, no database and no Docker service.
- A reduced, in-memory version of `/applications` (create, list, get,
  delete), as a didactic simplification, with the API's error body.
- Middleware (request id, access log, JSON body parsing, `requireJson`),
  routing, a 404 handler and a centralized error handler that never exposes
  internal details.
- Tests with `node:test` and Supertest on the compiled code, including the
  order in which Express runs each piece of a request.
- A comparison with NestJS (middleware, interceptors, controllers, exception
  filters, order of execution) and the deliberate differences from the API.

## PR 3 — Backend quality

Relations and constraints, indexes, more elaborate queries, transactions,
concurrency, pagination and sorting, additional tests and notes on differences
with PostgreSQL.

## PR 4 — Frontend foundation

SvelteKit application with TypeScript and Tailwind CSS: folder structure,
layout, navigation, environment variables and initial integration with the
backend.

## PR 5 — Applications frontend

List, create form, edit, delete, filters, validation, loading and error states,
responsive design.

## PR 6 — Dashboard and tracking

Dashboard, statistics, change history, interview tracking and a Kanban board.

## PR 7 — Jenkins and CI/CD

Jenkins in Docker, declarative `Jenkinsfile`, stages, environment variables,
credentials, tests and Docker image builds. Continuous deployment will be
evaluated afterwards.

The pipeline must automate the steps that are manual today before the E2E
tests: creating the `job_tracker_test` database (the `db-init` run with
`DB_NAME=job_tracker_test`) and the database the calendar date suite connects
to (`DB_NAME`, `job_tracker` locally). It will also be the first run of the
calendar date suite on Linux.
