import type { Migration } from '../migrator';

/**
 * Creates the `applications` table. Written in T-SQL rather than with
 * queryInterface.createTable() to control the exact SQL Server types and to
 * name every constraint (SQL Server would otherwise generate names such as
 * CK__applicati__sourc__3B75D760, which later migrations cannot reference
 * reliably). See docs/sql-server-notes.md for the design decisions.
 *
 * SQL Server supports transactional DDL, so the table and its index are
 * created atomically.
 */
export const up: Migration = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query(
      `
      CREATE TABLE dbo.applications (
        id                 INT IDENTITY(1, 1) NOT NULL,
        company            NVARCHAR(200)      NOT NULL,
        role               NVARCHAR(200)      NOT NULL,
        source             NVARCHAR(20)       NOT NULL,
        status             NVARCHAR(20)       NOT NULL
          CONSTRAINT DF_applications_status DEFAULT N'applied',
        applied_at         DATE               NOT NULL,
        follow_up_at       DATE               NULL,
        contact_name       NVARCHAR(200)      NULL,
        contact_url        NVARCHAR(2048)     NULL,
        salary_expectation DECIMAL(12, 2)     NULL,
        salary_currency    CHAR(3)            NULL,
        notes              NVARCHAR(MAX)      NULL,
        created_at         DATETIMEOFFSET(3)  NOT NULL
          CONSTRAINT DF_applications_created_at DEFAULT SYSUTCDATETIME(),
        updated_at         DATETIMEOFFSET(3)  NOT NULL
          CONSTRAINT DF_applications_updated_at DEFAULT SYSUTCDATETIME(),

        CONSTRAINT PK_applications PRIMARY KEY CLUSTERED (id),

        -- The binary collation makes the comparison case-sensitive: the
        -- database default (SQL_Latin1_General_CP1_CI_AS) would accept
        -- 'LinkedIn' or 'APPLIED'.
        -- SQL Server ignores trailing spaces in = and IN comparisons under
        -- every collation, so 'linkedin ' would also pass the IN list; the
        -- DATALENGTH comparison rejects any value with trailing spaces.
        CONSTRAINT CK_applications_source CHECK (
          source COLLATE Latin1_General_100_BIN2
            IN (N'linkedin', N'getonboard', N'other')
          AND DATALENGTH(source) = DATALENGTH(RTRIM(source))
        ),
        CONSTRAINT CK_applications_status CHECK (
          status COLLATE Latin1_General_100_BIN2
            IN (N'applied', N'screening', N'interview', N'offer', N'rejected', N'withdrawn')
          AND DATALENGTH(status) = DATALENGTH(RTRIM(status))
        ),

        CONSTRAINT CK_applications_salary_expectation CHECK (
          salary_expectation >= 0
        ),
        -- ISO 4217 alphabetic code: exactly three uppercase letters.
        CONSTRAINT CK_applications_salary_currency CHECK (
          salary_currency COLLATE Latin1_General_100_BIN2 LIKE '[A-Z][A-Z][A-Z]'
        ),
        -- An amount without a currency is ambiguous.
        CONSTRAINT CK_applications_salary_currency_required CHECK (
          salary_expectation IS NULL OR salary_currency IS NOT NULL
        )
      );
      `,
      { transaction },
    );

    // Supports listing applications filtered by status, newest first.
    await queryInterface.sequelize.query(
      `
      CREATE NONCLUSTERED INDEX IX_applications_status_applied_at
        ON dbo.applications (status, applied_at DESC);
      `,
      { transaction },
    );
  });
};

export const down: Migration = async ({ context: queryInterface }) => {
  // Dropping the table also drops its constraints and indexes.
  await queryInterface.sequelize.query('DROP TABLE dbo.applications;');
};
