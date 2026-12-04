-- Creates the application database when it does not exist yet.
-- Idempotent: running it again leaves the existing database untouched.
-- $(DB_NAME) is a sqlcmd scripting variable passed with `-v DB_NAME=...`.
-- sqlcmd substitutes it as plain text, so the name is checked first: only
-- letters, digits and underscores are accepted.
SET NOCOUNT ON;

IF N'$(DB_NAME)' = N''
    OR LEN(N'$(DB_NAME)') > 128
    OR N'$(DB_NAME)' COLLATE Latin1_General_100_BIN2 LIKE N'%[^A-Za-z0-9_]%'
BEGIN
    RAISERROR (N'Invalid DB_NAME: use 1-128 letters, digits or underscores.', 16, 1);
    RETURN;
END

IF DB_ID(N'$(DB_NAME)') IS NULL
BEGIN
    -- The collation is set explicitly so the database does not depend on the
    -- server default (which MSSQL_COLLATION or a managed service can change).
    -- Column comparisons are case-insensitive unless a constraint or query
    -- overrides the collation; see docs/sql-server-notes.md.
    CREATE DATABASE [$(DB_NAME)] COLLATE SQL_Latin1_General_CP1_CI_AS;
    PRINT N'Database [$(DB_NAME)] created.';
END
ELSE
BEGIN
    PRINT N'Database [$(DB_NAME)] already exists. Nothing to do.';
END
GO
