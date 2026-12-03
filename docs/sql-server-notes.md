# SQL Server notes

Design decisions for the database layer, and the SQL Server behaviors that
differ from PostgreSQL. Read this before changing the schema, the connection
settings or the Docker setup.

## Local vs production configuration

The local setup is deliberately simple. A production configuration must
differ in the following ways; none of it is implemented yet.

| Aspect | Local development (this repository) | Production |
| --- | --- | --- |
| SQL Server | `mssql/server:2022-CU28-ubuntu-22.04` container, Developer edition | A managed or licensed instance (Azure SQL, Amazon RDS for SQL Server, or a licensed install). The Developer edition may not be used in production |
| Login used by the API | `sa` | A dedicated login with only the permissions the application needs (for example `db_datareader` and `db_datawriter`, or explicit `GRANT`s on its tables). Never `sa` |
| Login used by migrations | `sa` | A separate login allowed to change the schema (for example `db_ddladmin`), used only by the migration step of the deployment |
| Credentials | `.env` file, ignored by Git | A secret manager (AWS Secrets Manager, Azure Key Vault, Jenkins credentials), injected as environment variables |
| `DB_ENCRYPT` | `true` | `true` |
| `DB_TRUST_SERVER_CERTIFICATE` | `true`, because the container uses a self-signed certificate | `false`, so the server certificate is validated against a trusted CA. If the provider uses its own CA (for example RDS), its bundle is passed to Tedious through `cryptoCredentialsDetails` instead of trusting every certificate |
| Network | Ports bound to `127.0.0.1` | Database in a private network, reachable only from the application |
| Database creation | `db-init` service with `sa` | Created once by infrastructure provisioning |

The API enforces the most dangerous of these rules itself: it refuses to start
when `DB_TRUST_SERVER_CERTIFICATE=true` and `NODE_ENV` is neither
`development` nor `test`.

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
- **Lazy connection.** Creating the `Sequelize` instance does not connect; the
  pool opens a connection on the first query. As a result the API starts even
  when SQL Server is down, and `GET /health` can report it with a 503. The
  connection is not established through `@nestjs/sequelize` (which would call
  `authenticate()` at startup, and `sync()` by default when models are
  auto-loaded); a plain Nest provider exposes the `Sequelize` instance.
- **Pool.** At most 5 connections; acquiring one fails after 10 seconds rather
  than queueing requests indefinitely while the database is unreachable.

## Database creation

The official image only creates the system databases (`master`, `model`,
`msdb`, `tempdb`); there is no equivalent of PostgreSQL's `POSTGRES_DB`
variable, and no `/docker-entrypoint-initdb.d` directory. The `db-init`
service runs `sqlcmd` from the same image after the healthcheck passes:

```sql
IF DB_ID(N'job_tracker') IS NULL
    CREATE DATABASE [job_tracker];
```

The check makes it idempotent. `CREATE DATABASE` without options uses the
server defaults: data files under `/var/opt/mssql/data` (inside the named
volume) and the server collation, `SQL_Latin1_General_CP1_CI_AS`.

## Healthcheck

`pg_isready` only checks whether PostgreSQL accepts connections. SQL Server has
no equivalent tool, so the healthcheck logs in and runs a query:

```sh
/opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -b -Q 'SELECT 1'
```

- `mssql-tools18` is the client shipped in recent SQL Server 2022 images. It
  encrypts by default; `-C` trusts the self-signed certificate.
- `-b` makes `sqlcmd` exit with a non-zero code when the statement fails.
- The password comes from the `SQLCMDPASSWORD` environment variable rather
  than `-P`, so it does not appear in the container's process list.

## Migrations

- Only versioned migrations change the schema. `sequelize.sync()` is never
  used: it cannot express renames or data migrations, and it can silently
  diverge from what production has.
- The runner is **Umzug 3** (the library sequelize-cli itself is built on,
  although sequelize-cli 6 still bundles Umzug 2). Migrations are TypeScript
  files compiled with the application; they run from `dist/`, so the runtime
  image needs neither `ts-node` nor sequelize-cli.
- Applied migrations are recorded by file name in the `SequelizeMeta` table,
  the same format sequelize-cli uses.
- The CLI (`src/database/migrate.ts`) boots a Nest application context with
  only the configuration and database modules, so migrations use exactly the
  same validated configuration and connection as the API.
- **Transactional DDL.** Like PostgreSQL (and unlike MySQL), SQL Server can
  roll back `CREATE TABLE`, `ALTER TABLE` and `CREATE INDEX` inside a
  transaction. Each migration wraps its statements in one transaction, so a
  failure leaves no half-created objects. The row in `SequelizeMeta` is
  written by Umzug after the migration succeeds, outside that transaction.
- The first migration is written in T-SQL instead of
  `queryInterface.createTable()`, to control the exact types and to name every
  constraint (see below).

## The `applications` table

| Column | Type | Null | Notes |
| --- | --- | --- | --- |
| `id` | `INT IDENTITY(1,1)` | no | `PK_applications`, clustered |
| `company` | `NVARCHAR(200)` | no | |
| `role` | `NVARCHAR(200)` | no | |
| `source` | `NVARCHAR(20)` | no | `linkedin`, `getonboard`, `other` |
| `status` | `NVARCHAR(20)` | no | Default `applied`; `applied`, `screening`, `interview`, `offer`, `rejected`, `withdrawn` |
| `applied_at` | `DATE` | no | |
| `follow_up_at` | `DATE` | yes | |
| `contact_name` | `NVARCHAR(200)` | yes | |
| `contact_url` | `NVARCHAR(2048)` | yes | |
| `salary_expectation` | `DECIMAL(12,2)` | yes | Must be `>= 0` |
| `salary_currency` | `CHAR(3)` | yes | ISO 4217 code; required when `salary_expectation` is set |
| `notes` | `NVARCHAR(MAX)` | yes | |
| `created_at` | `DATETIMEOFFSET(3)` | no | Default `SYSUTCDATETIME()` |
| `updated_at` | `DATETIMEOFFSET(3)` | no | Default `SYSUTCDATETIME()` |

Index: `IX_applications_status_applied_at (status, applied_at DESC)`, for
listing applications filtered by status, newest first.

### Identifier: `INT IDENTITY`

`IDENTITY(1,1)` is SQL Server's auto-increment, the counterpart of PostgreSQL's
`GENERATED ... AS IDENTITY` or `SERIAL`. `INT` (up to about 2.1 billion rows)
is more than enough for one person's applications. A `UNIQUEIDENTIFIER` filled
with `NEWID()` would fragment the clustered index, because random values are
inserted all over it; sequential integers always append at the end.

### Text: `NVARCHAR`, not `VARCHAR`

In PostgreSQL, `varchar` and `text` always use the database encoding,
normally UTF-8. In SQL Server, `VARCHAR` stores single-byte characters in the
code page of the column's collation (Latin-1 by default), so characters
outside it are replaced with `?`. `NVARCHAR` stores UTF-16 and accepts any
character, at two bytes per character for Latin text. (SQL Server 2019 added
`_UTF8` collations that make `VARCHAR` UTF-8, but they are not the default.)

Lengths: `NVARCHAR(200)` for names and roles; `NVARCHAR(2048)` for URLs, a
common practical limit; `NVARCHAR(MAX)` (up to 2 GB, equivalent to `text`) for
free-form notes, whose length the API will validate in PR 2. A `MAX` column cannot be an
index key, which is acceptable for notes.

`salary_currency` is `CHAR(3)`: ISO 4217 codes are always three ASCII letters,
so a fixed-length, single-byte type is exact.

### Allowed values: `CHECK` constraints instead of `ENUM`

SQL Server has no `ENUM` type and no `CREATE TYPE ... AS ENUM` like
PostgreSQL. The options are a `CHECK` constraint or a lookup table with a
foreign key. With fixed, code-defined lists, `CHECK` constraints are simpler;
a lookup table becomes worthwhile when values need extra attributes or must be
editable without a migration.

Values are stored in lowercase (`linkedin`, `getonboard`); the frontend will
map them to display labels.

### Collation and case sensitivity

The default collation, `SQL_Latin1_General_CP1_CI_AS`, is case-insensitive
(`CI`) and accent-sensitive (`AS`). In PostgreSQL comparisons are
case-sensitive by default. With a case-insensitive collation,
`CHECK (source IN ('linkedin', ...))` would also accept `'LinkedIn'` and store
it as written, so the constraints compare with an explicit binary collation:

```sql
CHECK (source COLLATE Latin1_General_100_BIN2 IN (N'linkedin', N'getonboard', N'other'))
```

The same applies to the currency pattern: under a case-insensitive collation
`LIKE '[A-Z][A-Z][A-Z]'` would accept `usd`. The column data keeps the default
collation, so searches on text columns (for example by company) remain
case-insensitive, which is what users expect.

### Constraint names

SQL Server generates names such as `CK__applicati__sourc__3B75D760` for
unnamed constraints and defaults. Those names differ in every database, so a
later migration that needs to drop or change the constraint cannot reference
it reliably. Every constraint and default is therefore named explicitly:
`PK_`, `DF_`, `CK_` and `IX_` prefixes followed by table and column.

A `CHECK` constraint passes when its condition is `UNKNOWN`, which is what a
comparison with `NULL` yields. That is why
`CK_applications_salary_currency` does not need an `IS NULL` branch, and why
"currency required when there is an amount" needs its own constraint:
`salary_expectation IS NULL OR salary_currency IS NOT NULL`.

### Money: `DECIMAL(12,2)` and a separate currency

- `DECIMAL(12,2)` stores exact values up to 9,999,999,999.99, enough for annual
  salaries in currencies with large nominal amounts (CLP, COP).
- SQL Server's `MONEY` type is avoided: it is not standard SQL, has a fixed
  four-digit scale and loses precision in intermediate results of
  multiplication and division.
- The amount is meaningless without its currency, hence `salary_currency`.
- Tedious returns `DECIMAL` values as JavaScript `number`s, whereas the
  PostgreSQL driver (`pg`) returns `numeric` as a string. Twelve significant
  digits fit within a double's exact range, but arithmetic on amounts in the
  API must still avoid floating-point rounding.

### Dates and times

| Column | Type | Why |
| --- | --- | --- |
| `applied_at`, `follow_up_at` | `DATE` | They are calendar days, not instants. A `DATE` has no time zone, so it never shifts a day when converted between zones. In Sequelize they map to `DataTypes.DATEONLY`, read as `'YYYY-MM-DD'` strings |
| `created_at`, `updated_at` | `DATETIMEOFFSET(3)` | Instants. Millisecond precision matches JavaScript `Date` |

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
- SQL Server has no `ON UPDATE CURRENT_TIMESTAMP`, and PostgreSQL does not
  either. The `DEFAULT` only applies on insert; Sequelize sets `updated_at`
  when the application updates a row. Changes made outside the application
  would need a trigger.

### Index

`IX_applications_status_applied_at` covers the expected main query: filter by
`status` and sort by `applied_at` descending. Indexes for other access paths
are part of PR 3.
