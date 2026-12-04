import type { DatabaseSettings } from './sequelize-options';

type CalendarDateModule = typeof import('./calendar-date');
type SequelizeOptionsModule = typeof import('./sequelize-options');
type SequelizeModule = typeof import('sequelize');

/** Shape of the Sequelize internals these tests inspect (not in its typings). */
interface MssqlDateOnly {
  parse: unknown;
}
type ParserStoreFactory = (dialect: string) => {
  get(typeId: number): unknown;
};

interface IsolatedModules {
  calendarDate: CalendarDateModule;
  sequelizeOptions: SequelizeOptionsModule;
  sequelize: SequelizeModule;
  dateOnly: () => MssqlDateOnly;
  parserStore: ParserStoreFactory;
}

const TDS_DATE_TYPE_ID = 40;

const settings: DatabaseSettings = {
  DB_HOST: 'localhost',
  DB_PORT: 1433,
  DB_NAME: 'job_tracker',
  DB_USER: 'sa',
  DB_PASSWORD: 'secret',
  DB_ENCRYPT: true,
  DB_TRUST_SERVER_CERTIFICATE: false,
};

/**
 * Runs `test` with fresh copies of Sequelize and of the modules under test,
 * so it starts from the unpatched Sequelize parser instead of whatever an
 * earlier test installed. The whole body runs inside the isolated registry
 * because Sequelize loads its dialect lazily, when an instance is created.
 * Creating an instance does not connect.
 */
async function inIsolation(
  test: (modules: IsolatedModules) => Promise<void> | void,
): Promise<void> {
  await jest.isolateModulesAsync(async () => {
    const sequelize = require('sequelize') as SequelizeModule;
    await test({
      calendarDate: require('./calendar-date') as CalendarDateModule,
      sequelizeOptions:
        require('./sequelize-options') as SequelizeOptionsModule,
      sequelize,
      dateOnly: () =>
        (
          sequelize.DataTypes as unknown as {
            mssql: { DATEONLY: MssqlDateOnly };
          }
        ).mssql.DATEONLY,
      // Internal module: the only way to check which parser Sequelize will
      // apply to TDS type 40. It has no type declarations.
      parserStore:
        require('sequelize/lib/dialects/parserStore') as ParserStoreFactory,
    });
  });
}

describe('parseCalendarDate', () => {
  it.each(['2026-12-03', '0001-01-01', '9999-12-31'])(
    'returns %s for a Date at midnight UTC of that day',
    (day) =>
      inIsolation(({ calendarDate }) => {
        expect(
          calendarDate.parseCalendarDate(new Date(`${day}T00:00:00.000Z`)),
        ).toBe(day);
      }),
  );
});

describe('installCalendarDateParser', () => {
  it('replaces the static parse method of DataTypes.mssql.DATEONLY, idempotently', () =>
    inIsolation(({ calendarDate, dateOnly }) => {
      expect(dateOnly().parse).not.toBe(calendarDate.parseCalendarDate);

      calendarDate.installCalendarDateParser();
      calendarDate.installCalendarDateParser();

      expect(dateOnly().parse).toBe(calendarDate.parseCalendarDate);
    }));

  it('is installed by buildSequelizeOptions', () =>
    inIsolation(({ calendarDate, sequelizeOptions, dateOnly }) => {
      sequelizeOptions.buildSequelizeOptions(settings);

      expect(dateOnly().parse).toBe(calendarDate.parseCalendarDate);
    }));

  it('is the parser Sequelize registers for SQL Server DATE values', () =>
    inIsolation(
      async ({ calendarDate, sequelizeOptions, sequelize, parserStore }) => {
        const instance = new sequelize.Sequelize(
          sequelizeOptions.buildSequelizeOptions(settings),
        );

        try {
          expect(parserStore('mssql').get(TDS_DATE_TYPE_ID)).toBe(
            calendarDate.parseCalendarDate,
          );
        } finally {
          await instance.close();
        }
      },
    ));

  it('survives the creation of another instance', () =>
    inIsolation(
      async ({ calendarDate, sequelizeOptions, sequelize, parserStore }) => {
        const first = new sequelize.Sequelize(
          sequelizeOptions.buildSequelizeOptions(settings),
        );
        // Created without buildSequelizeOptions: its connection manager
        // re-registers the parsers and must pick up the patched method.
        const second = new sequelize.Sequelize({
          dialect: 'mssql',
          host: settings.DB_HOST,
          logging: false,
        });

        try {
          expect(parserStore('mssql').get(TDS_DATE_TYPE_ID)).toBe(
            calendarDate.parseCalendarDate,
          );
        } finally {
          await Promise.all([first.close(), second.close()]);
        }
      },
    ));

  describe('when the Sequelize internals have changed', () => {
    afterEach(() => {
      jest.dontMock('sequelize');
    });

    function installWith(dataTypes: unknown): () => void {
      let install: (() => void) | undefined;
      jest.isolateModules(() => {
        jest.doMock('sequelize', () => ({ DataTypes: dataTypes }));
        install = (require('./calendar-date') as CalendarDateModule)
          .installCalendarDateParser;
      });
      if (!install) {
        throw new Error('isolateModules did not run');
      }
      return install;
    }

    it('fails when DataTypes.mssql is missing', () => {
      expect(installWith({})).toThrow(
        /DataTypes\.mssql is missing.*sequelize 6\.37\.8/,
      );
    });

    it('fails when parse is not an own static method', () => {
      // parse is inherited, not an own property: Sequelize would not
      // register it.
      const dateOnly: object = Object.create(
        { parse: (): string => '' },
        { types: { value: { mssql: [TDS_DATE_TYPE_ID] } } },
      );

      expect(installWith({ mssql: { DATEONLY: dateOnly } })).toThrow(
        /no own static parse method.*sequelize 6\.37\.8/,
      );
    });

    it('fails when DATEONLY is not registered for TDS type 40', () => {
      const dateOnly = { parse: (): string => '', types: { mssql: [] } };

      expect(installWith({ mssql: { DATEONLY: dateOnly } })).toThrow(
        /not registered for TDS type 40.*sequelize 6\.37\.8/,
      );
    });
  });
});
