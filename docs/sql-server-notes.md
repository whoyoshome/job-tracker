# SQL Server notes

Design decisions for the database layer, and the SQL Server behaviors that
differ from PostgreSQL. PostgreSQL is the reference point because it is the
database the project owner already knows well; the comparisons show what
changes when moving to SQL Server. Read this before changing the schema, the
connection settings or the Docker setup. Commands to run the project are in
the [README](../README.md).

The work is split into steps, each delivered as one pull request and numbered
"PR 1", "PR 2", ... in the [roadmap](ROADMAP.md). Statements about code that
later PRs will add (the frontend, pagination, concurrency control) are marked
as planned. The REST contract itself is described in the
[README](../README.md#applications-api).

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

## Database errors: 503 and 500

Sequelize turns driver errors into its own classes. A global Nest exception
filter (`src/common/database-exception.filter.ts`) maps them to HTTP
responses; the bodies are listed in the
[README](../README.md#errors).

**`503 Database unavailable`** when the database could not be used:

- Any `ConnectionError`, raised when Sequelize cannot open a connection:
  refused, host not found or unreachable, connection timeout, no free pool
  slot within `acquire`, and `AccessDeniedError`. The last one also covers a
  wrong password and a database that does not exist, which SQL Server reports
  as a failed login (see [Database creation](#database-creation)); the log
  line names the error, so it can be told apart from an outage.
- A `DatabaseError` whose driver code (`error.parent.code`, set by Tedious) is
  one of `ETIMEOUT` (the query exceeded `requestTimeout`), `ECLOSE` (the
  connection closed during the request), `EINVALIDSTATE` (a request on a
  connection in an unusable state) or `ECONNRESET` (the socket was reset).

The list only grows with evidence: a code is added after it has been seen in a
real failure, not because it sounds transient. Any other error, including a
mid-query failure reported with a code that is not in the list (for example
`EPIPE`), a constraint violation, a conversion error or a deadlock (error
1205), returns the generic `500`, exactly the body of any other unhandled
error. A 503 is a warning in the log; a 500 is logged as an error.

**What is logged.** Only a one-line summary: the error name, the driver code,
the SQL Server error number and the message, for example
`SequelizeDatabaseError code=EREQUEST number=8134: Divide by zero error
encountered.` The filter never logs the SQL text or its parameters, because
they may contain personal data (contact names, notes). The message, however,
is logged as SQL Server wrote it, and some SQL Server messages quote a value:
for example, error 2628 (string truncation) includes the truncated value. See
[Known limitations](#known-limitations). The logged stack trace is the
filter's, not the original error's; the summary identifies the failure.

**A 503 on a write does not mean the write was not applied.** A timeout or a
broken connection can happen after SQL Server committed the change, and the
API cannot tell the difference:

- **`POST`:** sending it again can create a duplicate application. The client
  should list the applications before retrying. Idempotency keys are out of
  scope for now.
- **`PATCH` and `DELETE`:** repeating them has the same effect as sending them
  once; a repeated `DELETE` returns `404` if the first one was applied.

The Swagger description of the 503 on `POST`, `PATCH` and `DELETE` warns
about it too.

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
free-form notes. A `MAX` column cannot be an index key, which is acceptable
for notes.

The API validates every length before writing, so a value that is too long is
a `400` instead of a SQL Server error. The limits match the columns (200 and
2048), plus 10,000 for `notes`, a limit of the API (the `NVARCHAR(MAX)` column
allows up to 2 GB). They count UTF-16 code units, the unit `NVARCHAR` counts,
and not visible characters or Unicode code points: an emoji outside the Basic
Multilingual Plane, such as 😀, takes two code units, so `NVARCHAR(200)` holds
at most 100 of them. The
validator (`src/common/max-utf16-length.decorator.ts`) compares
`string.length`, which counts UTF-16 code units. class-validator's
`@MaxLength` is not used: it counts code points, so `@MaxLength(200)` accepts
200 emojis (400 code units, measured), which SQL Server would then reject.
OpenAPI's `maxLength` also counts code points, so the Swagger description of
each limited field says "UTF-16 code units".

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
  arithmetic on amounts as floating-point numbers.

How the API carries amounts (PR 2b):

- **Over HTTP, a string.** `salaryExpectation` is a JSON string such as
  `"85000.50"`, validated with a pattern that only accepts what
  `DECIMAL(12,2)` can store: 0 to 9,999,999,999.99, up to two decimals, no
  sign, leading zeros or exponent. A JSON number would already have been
  parsed into a double before validation, so the API cannot tell `0.1` from
  `0.1000000000000000055`; a string reaches it exactly as sent.
- **To the driver, a number.** The service converts the validated string with
  `Number()` in one place (`toDecimalNumber` in `applications.service.ts`),
  keeping `null` (clears the amount) and `undefined` (leaves it out). Sequelize
  then types the parameter from the JavaScript value. Every value the pattern
  accepts has at most 12 significant digits, fewer than the 15 a double always
  preserves, so the value SQL Server stores is the one that was sent. This was
  measured on 1,522 values, and the E2E tests check the edges (`0`, `0.01`,
  `0.1`, `2147483647`, `2147483648`, `9999999999.99`) through SQL Server.
- **Back over HTTP, a string with two decimals.** Tedious returns the column
  as a number; the response formats it with `toFixed(2)`, so `0.1` is
  returned as `"0.10"`. `null` stays `null`.
- **Currency rule.** `CK_applications_salary_currency_required` is checked
  first by the API, which returns a `400` with a readable message. On `PATCH`
  the API checks the row as it would be after the change, so removing the
  currency of a row with an amount is rejected too.

### Dates and times

| Column | Type | Why |
| --- | --- | --- |
| `applied_at`, `follow_up_at` | `DATE` | They are calendar days, not instants. A `DATE` stores no time and no time zone |
| `created_at`, `updated_at` | `DATETIMEOFFSET(3)` | Instants. Millisecond precision matches JavaScript `Date` |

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
  The `DEFAULT` only applies on insert.

**Who writes the timestamps (PR 2b).** The `Application` model uses
`timestamps: true` and `underscored: true`, so Sequelize maps
`createdAt`/`updatedAt` to `created_at`/`updated_at` and fills them from the
**Node.js clock**: both on `create`, and `updated_at` on every `save` that
changes at least one column. The API never relies on the column defaults; they
only apply to rows inserted without those columns, such as with raw SQL.

- **Why the Node clock.** The alternative, a model default of
  `sequelize.fn('SYSUTCDATETIME')`, would leave the `Fn` object on the
  instance after `save()` instead of the stored value, so every `PATCH` would
  need an extra `reload()` query to return the real timestamp.
- **Consequence: two clocks.** Rows written by the API carry the time of the
  machine running Node; the defaults use SQL Server's clock. When the API runs
  on the host, that is the Windows clock, while SQL Server runs in Docker's
  Linux VM, whose clock can drift from the host's (for example after the
  computer wakes from sleep). The difference does not matter for ordering
  applications, which uses `applied_at` and `id`.
- **Updates outside the API** (raw queries, a SQL client) do not touch
  `updated_at`; that would need a trigger. Sequelize inserts with an
  `OUTPUT INSERTED.<column>, ...` clause to read the new row back, which SQL
  Server rejects on a table with triggers unless the model declares
  `hasTrigger: true`: adding a trigger requires that change too.

#### Calendar dates (`DATE`)

`applied_at` and `follow_up_at` are calendar days. Each must be read and
written as the same day in any time zone of the Node.js process: UTC in the
container, and the developer's zone (for example `America/Bogota` or
`America/Santiago`) when the API runs on the host. Nobody has to set `TZ` for
this to hold.

**Cause: Sequelize 6 converts `DATEONLY` in local time.** It uses
`moment(value).format('YYYY-MM-DD')`, which formats in the time zone of the
process, in both directions:

- **Reading:** with `useUTC: true`, Tedious returns a `DATE` as a JavaScript
  `Date` at midnight UTC (`readDate` in `tedious/lib/value-parser.js`). The
  mssql `DATEONLY` parser (`sequelize/lib/dialects/mssql/data-types.js`)
  formats it in local time, so west of UTC every date is read as the previous
  day. Sequelize picks the parser by the TDS type id of the column (40 for
  `DATE`) from a store shared by the whole process
  (`lib/dialects/parserStore.js`), so this applies to model queries and raw
  queries alike.
- **Writing:** `DATEONLY`'s `_sanitize` and `_stringify` (`lib/data-types.js`)
  do the same with the value being saved. A `'YYYY-MM-DD'` string is read as
  local midnight and formatted back in local time, so it always keeps its day.
  A `Date` at midnight UTC, such as `new Date('2026-12-03')` or a DTO field
  converted with `@Type(() => Date)`, is stored as the previous day west of
  UTC.

Measured before the fix against the local SQL Server container, through the
API's own Sequelize options:

| Process time zone | Stored | Read |
| --- | --- | --- |
| `UTC` | `2026-12-03` | `2026-12-03` |
| `America/Santiago` | `2026-12-03` | `2026-12-02` |
| `America/Bogota` | `2026-12-03` | `2026-12-02` |

**Fix: read `DATE` values in UTC.** `src/database/calendar-date.ts` replaces
the static `parse` method of `DataTypes.mssql.DATEONLY` with
`parseCalendarDate`, which returns `value.toISOString().slice(0, 10)`: the day
Tedious encoded, read in UTC, whatever the process time zone.

- **On the class, not on an instance.** Every new mssql connection manager
  re-registers the parsers in the shared store from these static methods
  (`refreshTypeParser`, which only takes an own `parse` property). A parser
  registered for one instance is therefore lost as soon as another instance
  is created; the method on the class survives (measured).
- **Installed explicitly.** `buildSequelizeOptions()` calls
  `installCalendarDateParser()` first. The API, the migration CLI and the
  E2E tests create their Sequelize instance as
  `new Sequelize(buildSequelizeOptions(...))`, so the parser is in place
  before the instance fills the store. A second call assigns the same
  function again, so the installation is idempotent.
- **Depends on `useUTC: true`.** With `useUTC: false` Tedious would return
  local midnight, and reading it in UTC would give the previous day east of
  UTC. `sequelize-options.ts` sets the option explicitly and its unit test
  checks it.
- **Checked at startup.** Before patching, `installCalendarDateParser()`
  checks that `DataTypes.mssql.DATEONLY` still exists, has an own static
  `parse` function and is registered for TDS type 40. If not, it throws an
  error that names the verified version (Sequelize 6.37.8), so the API fails
  at startup instead of returning shifted dates. The check cannot see a change
  in how Sequelize wires or applies the parser: the unit tests and the time
  zone suite catch that. **After every Sequelize upgrade, run
  `npm run test:e2e:timezones`.**
- **Process-wide, on purpose.** It covers every `DATE` column and every raw
  query. `DATETIMEOFFSET` columns have a different type id and are not
  affected.

**Writes: calendar dates are strings.** There is no write-side patch. Calendar
dates travel as `'YYYY-MM-DD'` strings end to end: never pass a `Date` to a
`DATEONLY` attribute or to a `where` on a `DATE` column. With strings, writes
keep their day in every zone measured, including Chile's daylight saving
transitions. A `Date` still shifts; the time zone suite records that
behavior. PR 2b enforces the contract: `string` model attributes, and DTOs
without `@Type(() => Date)`, validated with `@Matches(/^\d{4}-\d{2}-\d{2}$/)`
together with `@IsISO8601({ strict: true })` (on its own, the latter also
accepts a date with a time). The combination also rejects impossible days
(`2026-02-30`) and the years 0000–0099, so the range the API accepts is
`0100-01-01` to `9999-12-31` (measured). That range is documented, not
enforced by an extra rule: no realistic application date falls outside it.

**Alternatives considered:**

| Alternative | Why not |
| --- | --- |
| Register the parser on one instance (`refreshTypeParser`) | Lost when another instance is created (measured) |
| Force `TZ=UTC` | Hides the bug instead of fixing it, every entry point must remember it, and future "today" calculations would run in UTC |
| Tedious `useUTC: false` | Reverts a PR 1 decision, changes how `DATETIME2`, `DATETIME` and `TIME` are read, and does not fix writes of a `Date` |
| A custom Sequelize data type | `normalizeDataType` replaces `DATEONLY` subclasses with the dialect class, and the parser stays tied to type id 40 |
| `moment.tz.setDefault('UTC')` | New dependency (`moment-timezone`) and global state of another library |
| `patch-package` | New dependency and postinstall step; edits `node_modules` |
| Getters, `CONVERT` in queries or a `CHAR(10)` column | Per column, or a schema change; getters do not cover raw queries |
| Sequelize 7 | `@sequelize/core` is still an alpha (`7.0.0-alpha.48`) |

**How it is verified.**

- **Unit tests** (`src/database/calendar-date.spec.ts`, no database): the
  parser for `2026-12-03`, `0001-01-01` and `9999-12-31`; the installation and
  its idempotency; that the parser store returns it for type 40, also after a
  second instance created without `buildSequelizeOptions`; and the startup
  error when the internals change.
- **Time zone suite** (`test/calendar-date.tz-spec.ts`, run by
  `npm run test:e2e` or `npm run test:e2e:timezones`). A process cannot change
  its own time zone from a test, so a launcher (`test/run-timezone-tests.mts`)
  runs the suite in a separate process for `America/Bogota`,
  `America/Santiago` and `UTC`, with `TZ` set in its environment. An invalid
  zone silently falls back to UTC, so the launcher first checks the zone with
  an independent `node -p` and reports "time zone not applied" if it differs;
  the suite checks it again from inside.
- **What the suite checks in each zone:** the dates `0001-01-01`,
  `1900-01-01`, `2026-01-01`, `2026-04-05`, `2026-09-06`, `2026-12-31`,
  `2028-02-29` and `9999-12-31`, plus `NULL`, through `CAST`, `create`
  (checked with `CONVERT` on the server), `findAll`, `findByPk`, a raw query,
  `update`, `save` and `where`; that another Sequelize instance does not undo
  the fix; and that a `Date` still shifts on write.
- **Isolation.** Each test creates a global temporary table (`##`) in
  `tempdb` inside a transaction that is always rolled back, so nothing is
  written to `job_tracker` and nothing needs migrations. It is global because
  Tedious runs every query through `sp_executesql`, which drops a local (`#`)
  table when the call ends. Every query passes that transaction: without CLS,
  a query without it takes another pooled connection, which blocks on the
  uncommitted `CREATE TABLE` until the 8 s request timeout. When an error
  aborts the batch (such as conversion error 241), SQL Server rolls the
  transaction back by itself and Sequelize's own rollback then fails with
  error 3903; the suite tolerates only that error. If the process dies, SQL
  Server drops the table when the session closes.

**Measurements** (Node.js 26.13.1, Sequelize 6.37.8, Tedious 20.4.3, SQL
Server 2022 CU28):

| Measurement | Result |
| --- | --- |
| Without the fix, in Bogotá and Santiago | Stored `2026-12-03`, read `2026-12-02` by models and raw queries; a `Date` at midnight UTC stored as `2026-12-02` |
| Parser per instance vs. on the class | The first is lost when another instance is created; the second survives |
| With the fix, in Bogotá, Santiago and UTC | All dates, `NULL`, `update`, `where` and `CAST` exact |
| Suite run in Bogotá with the fix disabled | The four read tests fail; the write and `where` tests pass |
| `TZ` on Windows (PowerShell and Git Bash) | Applied to child processes: Bogotá offset 300, Santiago 180 |
| `TZ` on Alpine (`node:26.13.1-alpine`) | Applied: Bogotá 300, Santiago 180 and local midnight of 2026-09-06 at 01:00; `UTC` resolves as `UTC` |
| Invalid zone | Falls back to offset 0 without a warning: resolved as `Etc/Unknown` on Windows, `undefined` on Alpine |

The time zone suite itself has only run on Windows; it will first run on
Linux in the Jenkins pipeline (PR 7, planned).

**Daylight saving time in Chile.** In 2026, `America/Santiago` moves from
−03 to −04 at 2026-04-05 03:00 UTC (23:00–24:00 on April 4 happens twice) and
from −04 to −03 at 2026-09-06 04:00 UTC (local midnight of September 6 does
not exist; clocks jump to 01:00). The parser reads in UTC, so the transitions
do not affect it, and string writes on those days keep their day (measured).
These rules come from the time zone data bundled with Node.js
(`process.versions.tz`, `2026e` in Node.js 26.13.1). Chile has changed its
rules several times: if a Node.js upgrade brings different data, the suite's
daylight saving test fails with a message saying so. That is a change in the
time zone data, not in the fix; update the test's expected values.

### Index

`IX_applications_status_applied_at` matches the expected main query: filter by
`status` and sort by `applied_at` descending. With one person's data (hundreds
of rows) SQL Server would scan the table just as fast; the index is here as a
learning exercise, to compare execution plans with and without it. It does
not help an unfiltered list, and it has no tie-breaker for stable pagination.
PR 3 adds the indexes for real access paths and is expected to replace it.

The list endpoint (PR 2b) orders by `applied_at DESC, id DESC`, so rows on the
same day always come back in the same order. The index key does not end with
the `id DESC` tie-breaker, so it does not match the whole `ORDER BY`. That is
irrelevant at this size; PR 3 decides the final index together with
pagination.

## Known limitations

Accepted so far and left for later PRs (production items are in the
[table above](#local-only-setup-and-what-production-needs)):

- **A `Date` written to a `DATE` column still shifts** west of UTC (see
  [Calendar dates](#calendar-dates-date)). Calendar dates must be passed as
  `'YYYY-MM-DD'` strings; the API enforces it with `string` attributes and
  DTOs, but code that bypasses them (a script, a raw query) must follow the
  same rule.
- **The `DATE` fix relies on Sequelize internals.** The startup check catches
  a renamed or missing parser, not every internal change: after upgrading
  Sequelize, run `npm run test:e2e:timezones`.
- **Migrations inherit the API's `requestTimeout`.** A migration with a
  statement that runs longer will be cancelled; the CLI will need its own
  timeout when such a migration appears.
- **`/health` does not check the schema** (see
  [What /health guarantees](#connection-sequelize-and-tedious)).
- **Migrations are run by hand.** Only `job_tracker_test` is migrated
  automatically, by the API E2E suite. There is no migration step on API
  startup or deployment, no lock against two runners at once, and
  `db:migrate:undo` is not blocked in production.
- **Everything runs as `sa` locally,** so permission problems of the future
  least-privilege logins would only show up outside local development.
- **`mssql_data` is the only copy of the data.** `docker compose down -v`
  deletes it, including `job_tracker_test`; there is no backup.
- **`PATCH` uses no transaction or lock** (concurrency is PR 3). It reads the
  row, applies the changes in memory and saves them. Two concurrent `PATCH`
  requests can lose one of the updates; if both pass the currency check on
  their own but the result breaks it, SQL Server rejects the second with
  error 547 (`CHECK` constraint), which returns a `500`; and a `PATCH` that
  races a `DELETE` can return `200` for a row that no longer exists, because
  Sequelize does not check how many rows the `UPDATE` affected.
- **A `503` on a write may hide a successful write,** and a retried `POST`
  can create a duplicate (see
  [Database errors](#database-errors-503-and-500)). There are no idempotency
  keys.
- **Transient errors other than the 503 list return `500`,** including
  deadlocks (error 1205), which could be retried.
- **Two paths could still put a value in the logs.** Neither can happen
  today:
  - **Error 2628** (string truncation): its message includes the truncated
    value, and the filter logs the message. The API's `MaxUtf16Length`
    validation rejects values that are too long before they reach SQL
    Server, so this needs a limit in the code that no longer matches its
    column.
  - **Sequelize's `ValidationError` family** (for example
    `UniqueConstraintError`): these errors are not `DatabaseError`s, so the
    filter does not catch them. Nest's default handling would log the whole
    error object, whose properties can include the values that failed. They
    require a Sequelize validator, `allowNull` or a unique key beyond the
    primary key, and the model has none (a unique index may come with
    PR 3).
- **The list has no pagination;** it returns every row. PR 3 adds pagination.
- **Creating `job_tracker_test` is a manual step** (see the
  [README](../README.md#before-the-first-e2e-run)). The Jenkins pipeline
  (PR 7) must automate it.
