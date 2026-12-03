# SQL Server notes

Design decisions for the database layer, and the SQL Server behaviors that
differ from PostgreSQL. PostgreSQL is the reference point because it is the
database the project owner already knows well; the comparisons show what
changes when moving to SQL Server. Read this before changing the schema, the
connection settings or the Docker setup. Commands to run the project are in
the [README](../README.md).

The work is split into steps, each delivered as one pull request and numbered
"PR 1", "PR 2", ... in the [roadmap](ROADMAP.md). Statements about code that
later PRs will add (the Sequelize models, the REST endpoints) are marked as
planned.

## Local-only setup and what production needs

Everything in this repository targets local development. Before any
production use, each item below must change. Only the first is enforced by
the code today.

| Item | Local development | Production | Enforced? |
| --- | --- | --- | --- |
| Certificate | The container's self-signed certificate is trusted (`DB_TRUST_SERVER_CERTIFICATE=true`) | Validated against a trusted CA (`false`) | **Yes**, partly: the API refuses to start with `true` unless `NODE_ENV` is `development` or `test`. The Docker image sets `NODE_ENV=production` (Compose overrides it with `development`), but the config itself defaults to `development`, so a runner that sets no `NODE_ENV` skips the check |
| Logins | `sa` everywhere: API, migrations, `db-init`, healthcheck | Separate least-privilege logins. Application: read and write data (for example `db_datareader` + `db_datawriter`). Migrations: also change the schema, and read and write `SequelizeMeta`, Umzug's table of applied migrations (for example `db_ddladmin` + `db_datareader` + `db_datawriter`). The migration CLI reads the same `DB_USER`/`DB_PASSWORD` as the API, so its credentials would be supplied by overriding those variables for that process | No |
| Edition | Developer (`mcr.microsoft.com/mssql/server:2022-CU28-ubuntu-22.04`), not licensed for production | A licensed edition, the free Express edition (10 GB per database, enough for this data) or a managed service | No |
| Credentials | `.env` file | A secret manager | No |
| Other guards | — | Reject `DB_ENCRYPT=false` and `DB_USER=sa` | No |

## Connection: Sequelize and Tedious

- **Driver.** Sequelize 6 uses `tedious`, a pure JavaScript implementation of
  TDS, the SQL Server wire protocol. There is no native code to compile.
- **`trustServerCertificate`.** Tedious defaults it to `false`, but Sequelize 6
  overrides that default to `true` in its MSSQL connection manager
  (`lib/dialects/mssql/connection-manager.js`). If the option is left unset,
  any certificate is accepted without a warning. The API therefore always
  passes it explicitly from `DB_TRUST_SERVER_CERTIFICATE`.
- **Encryption.** Tedious encrypts the connection by default
  (`encrypt: true`). The value is passed explicitly from `DB_ENCRYPT`.
- **Plain Nest provider, no `@nestjs/sequelize`.** A Nest provider creates the
  `Sequelize` instance and the `Sequelize` class itself is the injection
  token ([database.module.ts](../apps/api/src/database/database.module.ts)).
  The goal is to learn Sequelize and how it fits into Nest's dependency
  injection without an extra layer. `@nestjs/sequelize` would also add
  `sequelize-typescript` as a required dependency.
- **Lazy connection.** Creating the `Sequelize` instance does not connect; the
  pool opens a connection on the first query. As a result the API starts even
  when SQL Server is down, and `GET /health` can report it with a 503.
- **Pool and timeouts.** The values are in
  [sequelize-options.ts](../apps/api/src/database/sequelize-options.ts). The
  rule: Tedious's `connectTimeout` and `requestTimeout` stay below the pool's
  `acquire` timeout (Tedious defaults both to 15 s, longer than `acquire`). So
  no connection attempt or query holds a pool slot longer than a request is
  willing to wait for one, and a request that cannot get a slot fails after
  `acquire` instead of waiting indefinitely.
- **`/health` and the pool.** `/health` stops waiting after 2 seconds, but
  cannot cancel the query it started, which keeps its slot until it finishes
  or reaches `requestTimeout`. When the server is unresponsive (not refusing
  connections, which fails at once), a burst of probes can hold every slot for
  up to `requestTimeout`; requests arriving then fail after `acquire`. With
  one occasional client this is acceptable.
- **What `/health` guarantees.** A 200 means the API is running and SQL Server
  answered `SELECT 1`. It does not check the schema: it returns 200 before the
  migrations have run. It is a readiness signal, not a liveness signal: a 503
  means "do not send traffic", not "restart the API".

## Database creation

The official image only creates the system databases (`master`, `model`,
`msdb`, `tempdb`); there is no equivalent of PostgreSQL's `POSTGRES_DB`
variable, and no `/docker-entrypoint-initdb.d` directory. The `db-init`
service runs [create-database.sql](../docker/mssql/create-database.sql) with
`sqlcmd` from the same image, after the healthcheck passes. The database name
comes from `DB_NAME`, which Compose defaults to `job_tracker`, passed as a
sqlcmd scripting variable. Excerpt (the full script validates the name first):

```sql
IF DB_ID(N'$(DB_NAME)') IS NULL
BEGIN
    CREATE DATABASE [$(DB_NAME)] COLLATE SQL_Latin1_General_CP1_CI_AS;
END
```

- **Idempotent:** the `DB_ID` check skips creation when the database exists.
- **Validated name:** sqlcmd substitutes `$(DB_NAME)` as plain text, so the
  script first rejects any name that is not 1–128 letters, digits or
  underscores. The API applies the same rule to `DB_NAME`.
- **Explicit collation,** so the database does not depend on the server
  default (which `MSSQL_COLLATION` or a managed service's settings can
  change). See [Collation](#collation-case-accents-and-trailing-spaces). The
  script does not alter an existing database: one created earlier keeps its
  collation.
- Data files go to `/var/opt/mssql/data`, inside the `mssql_data` volume.

## Healthcheck

`pg_isready` only checks whether PostgreSQL accepts connections. SQL Server has
no equivalent tool, so the healthcheck logs in and runs a query:

```sh
/opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -b -Q 'SELECT 1' -o /dev/null
```

- `mssql-tools18` is the client shipped in recent SQL Server 2022 images. It
  encrypts by default; `-C` trusts the self-signed certificate.
- `-b` makes `sqlcmd` exit with a non-zero code when the statement fails.
- `docker-compose.yml` sets `SQLCMDPASSWORD` from `MSSQL_SA_PASSWORD`, so the
  password does not appear in the command line of the process (`-P`). It is
  still visible to anyone who can run `docker inspect`, like
  `MSSQL_SA_PASSWORD` itself.

## Migrations

- **The schema changes only through versioned migrations.** The application
  never calls `sequelize.sync()`: it cannot express renames or data
  migrations, and it can silently diverge from what production has.
- **The one exception is Umzug's own bookkeeping table.** Umzug's
  `SequelizeStorage` calls `sync()` on its internal model to create the
  `SequelizeMeta` table the first time migrations run. That table only stores
  the names of applied migrations; it is not part of the application schema.
- **Runner: Umzug 3.** Umzug is the library sequelize-cli is built on
  (sequelize-cli 6 bundles Umzug 2). Migrations are TypeScript files compiled
  with the application; they run from `dist/`, so the runtime image needs
  neither `ts-node` nor sequelize-cli. Applied migrations are recorded by the
  compiled file name (for example `20261203000000-create-applications.js`) in
  `SequelizeMeta`, the same format sequelize-cli uses.
- **Same configuration as the API.** The CLI
  ([migrate.ts](../apps/api/src/database/migrate.ts)) boots a Nest application
  context with only the configuration and database modules, so migrations use
  the same validated configuration and connection settings as the API. That
  includes the `requestTimeout`: a single migration statement that runs longer
  (a data migration, an index on a large table, a wait for a lock) is
  cancelled and rolled back. Today's migration takes milliseconds; see
  [Known limitations](#known-limitations).
- **Transactional DDL.** Like PostgreSQL (and unlike MySQL), SQL Server can
  roll back `CREATE TABLE`, `ALTER TABLE` and `CREATE INDEX` inside a
  transaction. By convention, each `up` with more than one statement wraps
  them in one transaction, so a failure leaves no half-created objects. The
  runner does not enforce this. A few statements cannot run inside a
  transaction (for example `ALTER DATABASE` and full-text index operations).
- **Recording happens after the transaction.** Umzug writes the row in
  `SequelizeMeta` after the migration's transaction has committed. If the
  process dies in between, the schema change is applied but not recorded, and
  the next run fails with "object already exists". Recovery is manual: insert
  the compiled file name (ending in `.js`) into `SequelizeMeta`, or revert the
  change by hand. A possible convention, not adopted yet, is to guard DDL with
  `IF OBJECT_ID(...) IS NULL` so that re-running a migration is harmless.
- **T-SQL rather than `queryInterface.createTable()`,** to control the exact
  types and to name every constraint (see below). New migrations follow the
  same convention; the steps are in the
  [README](../README.md#adding-a-migration).

## The `applications` table

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | `INT IDENTITY(1,1)` | no | `PK_applications`, clustered |
| `company` | `NVARCHAR(200)` | no | |
| `role` | `NVARCHAR(200)` | no | |
| `source` | `NVARCHAR(20)` | no | `linkedin`, `getonboard` (Get on Board, a Latin American job board), `other` |
| `status` | `NVARCHAR(20)` | no | Default `applied`; `applied`, `screening`, `interview`, `offer`, `rejected`, `withdrawn` |
| `applied_at` | `DATE` | no | |
| `follow_up_at` | `DATE` | yes | |
| `contact_name` | `NVARCHAR(200)` | yes | |
| `contact_url` | `NVARCHAR(2048)` | yes | |
| `salary_expectation` | `DECIMAL(12,2)` | yes | Must be `>= 0` |
| `salary_currency` | `CHAR(3)` | yes | Three uppercase letters, the ISO 4217 format; required when `salary_expectation` is set |
| `notes` | `NVARCHAR(MAX)` | yes | |
| `created_at` | `DATETIMEOFFSET(3)` | no | Default `SYSUTCDATETIME()` |
| `updated_at` | `DATETIMEOFFSET(3)` | no | Default `SYSUTCDATETIME()` |

Index: `IX_applications_status_applied_at (status, applied_at DESC)`; see
[Index](#index).

### Identifier: `INT IDENTITY`

`IDENTITY(1,1)` is SQL Server's auto-increment, the counterpart of PostgreSQL's
`GENERATED ... AS IDENTITY` or `SERIAL`. `INT` (up to about 2.1 billion rows)
is more than enough for one person's applications. A `UNIQUEIDENTIFIER` filled
with `NEWID()` would fragment the clustered index, because random values are
inserted all over it; sequential integers always append at the end.

SQL Server caches identity values, so an unclean shutdown (common with
containers) can leave a gap of up to 1,000 values. Identifiers carry no
meaning here, so gaps are harmless.

### Text: `NVARCHAR`, not `VARCHAR`

In PostgreSQL, `varchar` and `text` always use the database encoding,
normally UTF-8. In SQL Server, `VARCHAR` stores single-byte characters in the
code page of the column's collation (Latin-1 by default), so characters
outside it are replaced with `?`. `NVARCHAR` stores UTF-16 and accepts any
character, at two bytes per character for Latin text. (SQL Server 2019 added
`_UTF8` collations that make `VARCHAR` UTF-8, but they are not the default.)

Lengths: `NVARCHAR(200)` for names and roles; `NVARCHAR(2048)` for URLs, a
common practical limit; `NVARCHAR(MAX)` (up to 2 GB, equivalent to `text`) for
free-form notes. The API will validate the length of notes (planned). A `MAX`
column cannot be an index key, which is acceptable for notes.

`source` and `status` are `NVARCHAR` like every other text column, although
their values are ASCII codes; the few extra bytes keep the text columns
consistent. `salary_currency` is `CHAR(3)` because a currency code is always
exactly three ASCII letters, so a fixed-length, single-byte type is exact.

### Allowed values: `CHECK` constraints instead of `ENUM`

SQL Server has no `ENUM` type and no `CREATE TYPE ... AS ENUM` like
PostgreSQL. The options are a `CHECK` constraint or a lookup table with a
foreign key. With fixed, code-defined lists, `CHECK` constraints are simpler;
a lookup table becomes worthwhile when values need extra attributes or must be
editable without a migration. The Kanban board planned in PR 6 (column order,
labels) may be that trigger for `status`.

Values are stored in lowercase (`linkedin`, `getonboard`); the frontend will
map them to display labels (planned).

### Collation: case, accents and trailing spaces

The database collation, `SQL_Latin1_General_CP1_CI_AS`, is case-insensitive
(`CI`) and accent-sensitive (`AS`). PostgreSQL compares case-sensitively by
default. Three consequences for the constraints and the data:

**Case.** With a case-insensitive collation, `CHECK (source IN ('linkedin',
...))` would also accept `'LinkedIn'` and store it as written, so the
constraints compare with an explicit binary collation. The same applies to the
currency pattern: under a case-insensitive collation `LIKE '[A-Z][A-Z][A-Z]'`
would accept `usd`. That constraint checks the format only; it does not check
that the code is in the ISO 4217 list.

**Trailing spaces.** SQL Server ignores trailing spaces when comparing with
`=` or `IN`, under every collation including binary ones (ANSI padding
semantics), so `'linkedin '` would pass the `IN` list. The `source` and
`status` constraints therefore also require
`DATALENGTH(x) = DATALENGTH(RTRIM(x))`, which fails when the value ends in
spaces. `DATALENGTH` counts bytes and is not affected by padding rules.
`salary_currency` needs no such rule: the `LIKE` pattern requires three
letters, and a space is not a letter.

```sql
CHECK (
  source COLLATE Latin1_General_100_BIN2 IN (N'linkedin', N'getonboard', N'other')
  AND DATALENGTH(source) = DATALENGTH(RTRIM(source))
)
```

**Accents.** The column data keeps the database collation, so searches on
text columns (for example by company) are case-insensitive, which is what
users expect, but accent-sensitive: searching for `Telefonica` does not find
`Telefónica`. `SQL_Latin1_General_CP1_CI_AS` was kept because it is SQL
Server's long-standing default. It is a legacy `SQL_` collation, which also
compares `VARCHAR` and `NVARCHAR` with different rules (irrelevant here, since
every text column except `salary_currency` is `NVARCHAR`). The alternatives
are a Windows collation such as `Latin1_General_100_CI_AI` (accent-insensitive)
at database or column level, or accent-insensitive comparison only where
searches need it. The choice is deferred to PR 3, which adds the search
queries. Changing it later needs a migration that alters each affected column.

### Constraint names

SQL Server generates names such as `CK__applicati__sourc__3B75D760` for
unnamed constraints and defaults. Those names differ in every database, so a
later migration that needs to drop or change the constraint cannot reference
it reliably. Every constraint, default and index is therefore named
explicitly:

| Prefix | Object | Example |
| --- | --- | --- |
| `PK_` | Primary key; table name only | `PK_applications` |
| `DF_` | Default; table and column | `DF_applications_status` |
| `CK_` | Check; table and column, or table and rule when it spans columns | `CK_applications_source`, `CK_applications_salary_currency_required` |
| `IX_` | Index; table and key columns | `IX_applications_status_applied_at` |

A `CHECK` constraint passes when its condition is `UNKNOWN`, which is what a
comparison with `NULL` yields. That is why
`CK_applications_salary_currency` does not need an `IS NULL` branch, and why
"currency required when there is an amount" needs its own constraint,
`CK_applications_salary_currency_required`:
`salary_expectation IS NULL OR salary_currency IS NOT NULL`.

### Money: `DECIMAL(12,2)` and a separate currency

- `DECIMAL(12,2)` stores exact values up to 9,999,999,999.99, enough for annual
  salaries in currencies with large nominal amounts (CLP, COP).
- SQL Server's `MONEY` type is avoided: it is not standard SQL, has a fixed
  four-digit scale and loses precision in intermediate results of
  multiplication and division.
- The amount is meaningless without its currency, hence `salary_currency`.
- Tedious returns `DECIMAL` values as JavaScript `number`s, whereas the
  PostgreSQL driver (`pg`) returns `numeric` as a string. A double holds 15–17
  significant digits, so a 12-digit value survives the round trip unchanged,
  but a value such as `0.10` is not exact in binary: the API must not do
  arithmetic on amounts as floating-point numbers. How the API represents
  amounts is decided with the models (planned).

### Dates and times

| Column | Type | Why |
| --- | --- | --- |
| `applied_at`, `follow_up_at` | `DATE` | They are calendar days, not instants. A `DATE` stores no time and no time zone |
| `created_at`, `updated_at` | `DATETIMEOFFSET(3)` | Instants. Millisecond precision matches JavaScript `Date` |

**Known issue with `DATE` in Sequelize 6 (to fix with the models).** Sequelize
6 converts `DATEONLY` values with `moment(value).format('YYYY-MM-DD')`, which
uses the **local time zone of the Node.js process**, in both directions:

- **Reading:** Tedious returns a `DATE` as a JavaScript `Date` at midnight
  UTC, and the `DATEONLY` parser (`lib/dialects/mssql/data-types.js`) formats
  it in local time.
- **Writing:** `DATEONLY`'s `_sanitize` and `_stringify`
  (`lib/data-types.js`) do the same with the value being saved. A JavaScript
  `Date` at midnight UTC, such as `new Date('2026-12-03')` or a DTO field
  converted with `@Type(() => Date)`, is stored as the previous day.

In any time zone west of UTC this gives the previous day. Measured on reads
against the local SQL Server container through the API's own Sequelize
options:

| Process time zone | Stored | Read |
| --- | --- | --- |
| `UTC` | `2026-12-03` | `2026-12-03` |
| `America/Santiago` | `2026-12-03` | `2026-12-02` |
| `America/Bogota` | `2026-12-03` | `2026-12-02` |

The API container is not affected because the Node.js Alpine image runs in
UTC, but the API run on a developer machine is. No code reads or writes `DATE`
columns yet. The fix comes with the Sequelize models in PR 2 and must cover
both directions: for example, keep these values as `'YYYY-MM-DD'` strings end
to end (no `Date` objects in DTOs or models), or override both the parser and
the stringifier. It comes with a test that writes and then reads a date under
`TZ=America/Santiago`.

Instants:

- `DATETIMEOFFSET` is what Sequelize 6 uses for `DataTypes.DATE` on SQL Server.
  Unlike PostgreSQL's `timestamptz`, which converts to UTC and does not keep
  the offset, `DATETIMEOFFSET` stores the offset that was written. The
  application always writes UTC: Sequelize is configured with
  `timezone: '+00:00'`, and the defaults use `SYSUTCDATETIME()`.
- `SYSUTCDATETIME()` returns a `DATETIME2` in UTC; converting it to
  `DATETIMEOFFSET` gives offset `+00:00`. `SYSDATETIMEOFFSET()` would use the
  server's time zone instead, which is UTC in the container but not
  necessarily elsewhere.
- The alternative, `DATETIME2` holding UTC by convention, is two bytes smaller
  but relies on every writer following the convention, and does not match
  Sequelize's default mapping.
- Tedious's `useUTC: true` (its default, set explicitly) interprets values of
  types without an offset as UTC.
- Neither SQL Server nor PostgreSQL has MySQL's `ON UPDATE CURRENT_TIMESTAMP`.
  The `DEFAULT` only applies on insert. Once the models exist (planned),
  Sequelize will set `updated_at` when a row is updated through a model
  method; the models must map Sequelize's `createdAt`/`updatedAt` to these
  snake_case columns (`underscored: true` or explicit field names). Updates
  made with raw queries or outside the application would need a trigger.

### Index

`IX_applications_status_applied_at` matches the expected main query: filter by
`status` and sort by `applied_at` descending. With one person's data (hundreds
of rows) SQL Server would scan the table just as fast; the index is here as a
learning exercise, to compare execution plans with and without it. It does
not help an unfiltered list, and it has no tie-breaker for stable pagination.
PR 3 adds the indexes for real access paths and is expected to replace it.

## Known limitations

Accepted for PR 1 and left for later PRs (production items are in the
[table above](#local-only-setup-and-what-production-needs)):

- **`DATE` converted in the local time zone** (see
  [Dates and times](#dates-and-times)): fix and test with the models in PR 2.
- **Migrations inherit the API's `requestTimeout`.** A migration with a
  statement that runs longer will be cancelled; the CLI will need its own
  timeout when such a migration appears.
- **`/health` does not check the schema** (see
  [What /health guarantees](#connection-sequelize-and-tedious)).
- **Migrations are run by hand.** There is no automatic migration step, no
  lock against two runners at once, and `db:migrate:undo` is not blocked in
  production.
- **Everything runs as `sa` locally,** so permission problems of the future
  least-privilege logins would only show up outside local development.
- **`mssql_data` is the only copy of the data.** `docker compose down -v`
  deletes it; there is no backup.
