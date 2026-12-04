import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { DataTypes, QueryTypes, Sequelize } from 'sequelize';
import type { FindOptions, Model, ModelStatic, Transaction } from 'sequelize';
import { AppConfigModule } from '../src/config/app-config.module';
import { DatabaseModule } from '../src/database/database.module';

/**
 * Reads and writes SQL Server `DATE` values through Sequelize in the time zone
 * of this process, and checks that every value keeps its calendar day.
 *
 * Run it with `npm run test:e2e:timezones`. The launcher
 * (run-timezone-tests.mts) starts one Jest process per time zone with `TZ`
 * set in its environment: a Node process cannot change its own zone from a
 * test. SQL Server must be running (see README). Nothing is written to the
 * application database: each test works on a global temporary table in
 * tempdb, created inside a transaction that is always rolled back.
 */

const zone = requireZone();

function requireZone(): string {
  const value = process.env.CALENDAR_DATE_TEST_TZ;
  if (!value) {
    throw new Error(
      'CALENDAR_DATE_TEST_TZ is not set. Run this suite with ' +
        '`npm run test:e2e:timezones`, which starts one process per time ' +
        'zone and sets TZ for each of them.',
    );
  }
  return value;
}

/**
 * - 0001-01-01 and 9999-12-31: the range of `DATE`.
 * - 1900-01-01: historical offsets that are not whole hours.
 * - 2026-04-05 and 2026-09-06: Chile's daylight saving transitions; on
 *   2026-09-06 midnight does not exist in America/Santiago.
 * - 2026-01-01, 2026-12-31 and 2028-02-29: year boundaries and a leap day.
 */
const DATES = [
  '0001-01-01',
  '1900-01-01',
  '2026-01-01',
  '2026-04-05',
  '2026-09-06',
  '2026-12-31',
  '2028-02-29',
  '9999-12-31',
];
const NULL_ROW_ID = DATES.length + 1;

/** Rows as seeded: ids 1 to 8 hold DATES in order, the last one is NULL. */
const SEEDED_ROWS = [
  ...DATES.map((day, index) => ({ id: index + 1, d: day })),
  { id: NULL_ROW_ID, d: null },
];

const SENTINEL = new Date('2026-12-03T00:00:00.000Z');
const IS_UTC = zone === 'UTC';
const LABEL = `[${zone}, ${formatOffset(SENTINEL.getTimezoneOffset())} on 2026-12-03]`;

const TABLE_NAME_PATTERN = /^##calendar_date_e2e_\d+_[0-9a-f]{8}$/;

/** SQL Server: "Conversion failed when converting date and/or time from character string." */
const CONVERSION_FAILED = 241;
/** SQL Server: "The ROLLBACK TRANSACTION request has no corresponding BEGIN TRANSACTION." */
const NO_TRANSACTION_TO_ROLL_BACK = 3903;

interface ProbeAttributes {
  id: number;
  d: string | null;
}

/** Creation also accepts a `Date`, only for the characterization test. */
interface ProbeCreationAttributes {
  id: number;
  d?: string | Date | null;
}

type Probe = Model<ProbeAttributes, ProbeCreationAttributes>;

const ORDERED_BY_ID: FindOptions<ProbeAttributes> = { order: [['id', 'ASC']] };

interface StoredRow {
  id: number;
  stored: string | null;
}

let moduleRef: TestingModule | undefined;
let sequelize: Sequelize;
let tableName: string;
let quotedTable: string;
let probeModel: ModelStatic<Probe>;
let tx: Transaction | undefined;

/**
 * Adds the test transaction to query options. Every query of this suite goes
 * through it: there is no CLS, so a query without the transaction takes
 * another pooled connection, which blocks on the schema lock of the
 * uncommitted CREATE TABLE until the 8 s request timeout.
 */
function inTx(): { transaction: Transaction };
function inTx<T extends object>(options: T): T & { transaction: Transaction };
function inTx(options: object = {}): { transaction: Transaction } {
  if (!tx) {
    throw new Error('No active transaction for this test');
  }
  return { ...options, transaction: tx };
}

async function selectInTx<R extends object>(
  sql: string,
  replacements?: Record<string, unknown>,
): Promise<R[]> {
  return sequelize.query<R>(
    sql,
    inTx({ type: QueryTypes.SELECT, replacements }),
  );
}

/** Inserts SEEDED_ROWS with raw SQL, so read tests do not depend on writes. */
async function seedRows(): Promise<void> {
  for (const row of SEEDED_ROWS) {
    await sequelize.query(
      `INSERT INTO ${quotedTable} (id, d) VALUES (:id, :d)`,
      inTx({ replacements: row }),
    );
  }
}

/** Each row's value as SQL Server stores it, formatted by the server. */
async function storedRows(): Promise<StoredRow[]> {
  return selectInTx<StoredRow>(
    `SELECT id, CONVERT(char(10), d, 23) AS stored FROM ${quotedTable} ORDER BY id`,
  );
}

/** OBJECT_ID of the temporary table: `null` when it does not exist. */
async function tempTableId(
  options: { transaction?: Transaction } = {},
): Promise<number | null> {
  const [row] = await sequelize.query<{ id: number | null }>(
    'SELECT OBJECT_ID(:name) AS id',
    {
      ...options,
      type: QueryTypes.SELECT,
      replacements: { name: `tempdb..${quotedTable}` },
    },
  );
  return row?.id ?? null;
}

async function rollbackIfActive(
  transaction: Transaction | undefined,
): Promise<void> {
  if (!transaction || isFinished(transaction)) {
    return;
  }
  try {
    await transaction.rollback();
  } catch (error) {
    // An error that aborts the batch (a conversion error such as 241, or any
    // error under XACT_ABORT ON) makes SQL Server roll the transaction back
    // by itself. Sequelize does not know: its ROLLBACK fails with 3903 and it
    // destroys the connection. The table went away with the server-side
    // rollback, and rethrowing here would hide the test's real failure.
    if (sqlServerErrorNumber(error) !== NO_TRANSACTION_TO_ROLL_BACK) {
      throw error;
    }
  }
}

function isFinished(transaction: Transaction): boolean {
  // Sequelize sets `finished` ('commit' or 'rollback') before it sends the
  // statement, but its type declarations do not include it.
  return (
    (transaction as Transaction & { finished?: string }).finished !== undefined
  );
}

/** Sequelize keeps the Tedious error in `parent`; Tedious errors carry `number`. */
function sqlServerErrorNumber(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  if (
    'parent' in error &&
    typeof error.parent === 'object' &&
    error.parent !== null &&
    'number' in error.parent &&
    typeof error.parent.number === 'number'
  ) {
    return error.parent.number;
  }
  if ('number' in error && typeof error.number === 'number') {
    return error.number;
  }
  return undefined;
}

function formatOffset(minutesWestOfUtc: number): string {
  const sign = minutesWestOfUtc > 0 ? '-' : '+';
  const minutes = Math.abs(minutesWestOfUtc);
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mm = String(minutes % 60).padStart(2, '0');
  return `UTC${sign}${hh}:${mm}`;
}

// No hooks and no database: these checks run, and report the zone, even
// when SQL Server is down.
describe(`Process time zone ${LABEL}`, () => {
  it('is the zone requested by the launcher', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);
  });

  it(`reads midnight UTC of 2026-12-03 as day ${IS_UTC ? 3 : 2} in local time`, () => {
    expect(SENTINEL.getDate()).toBe(IS_UTC ? 3 : 2);
  });

  if (zone === 'America/Santiago') {
    it('has the 2026 Chilean daylight saving transitions', () => {
      const observed = {
        sep6MidnightHours: new Date(2026, 8, 6).getHours(),
        apr5MidnightHours: new Date(2026, 3, 5).getHours(),
        apr5MidnightOffset: new Date(2026, 3, 5).getTimezoneOffset(),
        apr4RepeatedHourOffset: new Date(
          2026,
          3,
          4,
          23,
          30,
        ).getTimezoneOffset(),
      };
      try {
        // 2026-09-06 00:00 does not exist (clocks jump to 01:00). 2026-04-05
        // 00:00 exists once, at -04. 23:00-24:00 on 2026-04-04 happens twice
        // and JavaScript picks the first one, at -03.
        expect(observed).toEqual({
          sep6MidnightHours: 1,
          apr5MidnightHours: 0,
          apr5MidnightOffset: 240,
          apr4RepeatedHourOffset: 180,
        });
      } catch (error) {
        throw new Error(
          `Node's time zone data (tzdata ${process.versions.tz ?? 'unknown'}) ` +
            'no longer has the 2026 transitions of America/Santiago that ' +
            'this suite was written for. This is a tzdata change, not a ' +
            `problem with the DATE parser. Observed: ${JSON.stringify(observed)}`,
          { cause: error },
        );
      }
    });
  }
});

describe(`SQL Server DATE values ${LABEL}`, () => {
  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, DatabaseModule],
    }).compile();
    sequelize = moduleRef.get(Sequelize);
    // Fails fast, once per time zone, when SQL Server is down.
    await sequelize.authenticate();

    tableName = `##calendar_date_e2e_${process.pid}_${randomUUID().slice(0, 8)}`;
    if (!TABLE_NAME_PATTERN.test(tableName)) {
      throw new Error(`Unexpected temporary table name: ${tableName}`);
    }
    quotedTable = `[${tableName}]`;

    // Only registers the model: the table is created by each test, inside
    // its transaction. Global (##) because Tedious runs every query through
    // sp_executesql, which drops a local (#) table when the call ends.
    probeModel = sequelize.define<Probe>(
      'CalendarDateProbe',
      {
        id: { type: DataTypes.INTEGER, primaryKey: true },
        d: { type: DataTypes.DATEONLY, allowNull: true },
      },
      { tableName, timestamps: false },
    );
  });

  beforeEach(async () => {
    tx = await sequelize.transaction();
    await sequelize.query(
      `CREATE TABLE ${quotedTable} (id INT NOT NULL PRIMARY KEY, d DATE NULL)`,
      inTx(),
    );
  });

  afterEach(async () => {
    const transaction = tx;
    tx = undefined;
    await rollbackIfActive(transaction);
  });

  afterAll(async () => {
    // Runs DatabaseModule.onApplicationShutdown, which closes the pool.
    await moduleRef?.close();
  });

  it('reads DATE values cast by SQL Server as the same day', async () => {
    const read: unknown[] = [];
    for (const day of DATES) {
      const [row] = await selectInTx<{ d: string }>(
        'SELECT CAST(:day AS date) AS d',
        { day },
      );
      read.push(row?.d);
    }

    expect(read).toEqual(DATES);
  });

  it('stores the day passed as a string to create', async () => {
    for (const [index, day] of DATES.entries()) {
      await probeModel.create({ id: index + 1, d: day }, inTx());
    }
    await probeModel.create({ id: NULL_ROW_ID, d: null }, inTx());

    expect(await storedRows()).toEqual(
      SEEDED_ROWS.map(({ id, d }) => ({ id, stored: d })),
    );
  });

  it('reads the stored day with findAll and findByPk', async () => {
    await seedRows();

    const rows = await probeModel.findAll(inTx(ORDERED_BY_ID));
    expect(rows.map((row) => ({ id: row.get('id'), d: row.get('d') }))).toEqual(
      SEEDED_ROWS,
    );

    for (const { id, d } of SEEDED_ROWS) {
      const row = await probeModel.findByPk(id, inTx());
      expect(row?.get('d')).toBe(d);
    }
  });

  it('reads the stored day with a raw query', async () => {
    await seedRows();

    expect(
      await selectInTx<ProbeAttributes>(
        `SELECT id, d FROM ${quotedTable} ORDER BY id`,
      ),
    ).toEqual(SEEDED_ROWS);
  });

  it('stores the day passed as a string to update and save', async () => {
    await seedRows();

    await probeModel.update({ d: '2028-02-29' }, inTx({ where: { id: 1 } }));
    const row = await probeModel.findByPk(2, inTx());
    if (!row) {
      throw new Error('Seeded row 2 is missing');
    }
    await row.set({ d: '2026-09-06' }).save(inTx());

    const [first, second] = await storedRows();
    expect(first).toEqual({ id: 1, stored: '2028-02-29' });
    expect(second).toEqual({ id: 2, stored: '2026-09-06' });
  });

  it('finds exactly the row of each day with where', async () => {
    await seedRows();

    for (const [index, day] of DATES.entries()) {
      const rows = await probeModel.findAll(
        inTx({ where: { d: day }, attributes: ['id'] }),
      );
      expect(rows.map((row) => row.get('id'))).toEqual([index + 1]);
    }
  });

  it('reads NULL as null', async () => {
    await seedRows();

    const row = await probeModel.findByPk(NULL_ROW_ID, inTx());
    expect(row?.get('d')).toBeNull();
    expect(
      await selectInTx<{ d: string | null }>(
        `SELECT d FROM ${quotedTable} WHERE id = :id`,
        { id: NULL_ROW_ID },
      ),
    ).toEqual([{ d: null }]);
  });

  it('keeps reading the stored day after another instance is created', async () => {
    await seedRows();

    // Created without buildSequelizeOptions. Its connection manager
    // re-registers the type parsers for the whole process; it never
    // connects, so the host does not matter.
    const other = new Sequelize({
      dialect: 'mssql',
      host: 'localhost',
      logging: false,
    });
    await other.close();

    const rows = await probeModel.findAll(inTx(ORDERED_BY_ID));
    expect(rows.map((row) => ({ id: row.get('id'), d: row.get('d') }))).toEqual(
      SEEDED_ROWS,
    );
  });

  it(`stores a Date at midnight UTC as ${IS_UTC ? 'the same day' : 'the previous day'} (known limitation)`, async () => {
    // Characterizes why calendar dates must be passed as strings: Sequelize
    // formats a Date in the local time zone when it writes it.
    await probeModel.create({ id: 1, d: SENTINEL }, inTx());

    expect(await storedRows()).toEqual([
      { id: 1, stored: IS_UTC ? '2026-12-03' : '2026-12-02' },
    ]);
  });

  it('drops the temporary table when the transaction is rolled back', async () => {
    expect(await tempTableId(inTx())).not.toBeNull();

    const transaction = tx;
    if (!transaction) {
      throw new Error('No active transaction for this test');
    }
    await transaction.rollback();

    // Without a transaction: after the rollback nothing holds a lock.
    expect(await tempTableId()).toBeNull();
  });

  it('cleans up when SQL Server aborts the transaction itself', async () => {
    const error = await sequelize
      .query(
        `INSERT INTO ${quotedTable} (id, d) VALUES (1, 'not-a-date')`,
        inTx(),
      )
      .then(
        () => undefined,
        (rejection: unknown) => rejection,
      );
    expect(sqlServerErrorNumber(error)).toBe(CONVERSION_FAILED);

    // SQL Server has already rolled the transaction back, so Sequelize's
    // ROLLBACK fails with 3903, which rollbackIfActive tolerates.
    expect(
      await selectInTx<{ open: number }>('SELECT @@TRANCOUNT AS [open]'),
    ).toEqual([{ open: 0 }]);
    // Sequelize reports the failed ROLLBACK with console.warn before it
    // destroys the connection; asserting it proves the 3903 path ran.
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(rollbackIfActive(tx)).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('no corresponding BEGIN TRANSACTION'),
      );
    } finally {
      warn.mockRestore();
    }

    expect(await tempTableId()).toBeNull();
  });
});
