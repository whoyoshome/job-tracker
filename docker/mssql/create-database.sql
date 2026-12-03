-- Creates the application database when it does not exist yet.
-- Idempotent: running it again leaves the existing database untouched.
-- $(DB_NAME) is a sqlcmd scripting variable passed with `-v DB_NAME=...`.
SET NOCOUNT ON;

IF DB_ID(N'$(DB_NAME)') IS NULL
BEGIN
    CREATE DATABASE [$(DB_NAME)];
    PRINT N'Database [$(DB_NAME)] created.';
END
ELSE
BEGIN
    PRINT N'Database [$(DB_NAME)] already exists. Nothing to do.';
END
GO
