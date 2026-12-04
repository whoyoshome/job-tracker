import { buildSequelizeOptions, DatabaseSettings } from './sequelize-options';

const settings: DatabaseSettings = {
  DB_HOST: 'mssql',
  DB_PORT: 1433,
  DB_NAME: 'job_tracker',
  DB_USER: 'sa',
  DB_PASSWORD: 'secret',
  DB_ENCRYPT: true,
  DB_TRUST_SERVER_CERTIFICATE: false,
};

describe('buildSequelizeOptions', () => {
  it('targets SQL Server with the configured connection settings', () => {
    const options = buildSequelizeOptions(settings);

    expect(options).toMatchObject({
      dialect: 'mssql',
      host: 'mssql',
      port: 1433,
      database: 'job_tracker',
      username: 'sa',
      password: 'secret',
      timezone: '+00:00',
    });
  });

  it('passes trustServerCertificate=false explicitly to override the Sequelize default', () => {
    const options = buildSequelizeOptions(settings);

    expect(options.dialectOptions).toEqual({
      options: {
        encrypt: true,
        trustServerCertificate: false,
        useUTC: true,
        connectTimeout: 5_000,
        requestTimeout: 8_000,
      },
    });
  });

  it('keeps Tedious timeouts below the pool acquire timeout', () => {
    const options = buildSequelizeOptions(settings);
    const acquire = options.pool?.acquire ?? 0;
    const tedious = (
      options.dialectOptions as {
        options: { connectTimeout: number; requestTimeout: number };
      }
    ).options;

    expect(tedious.connectTimeout).toBeLessThan(acquire);
    expect(tedious.requestTimeout).toBeLessThan(acquire);
  });

  it('forwards trustServerCertificate=true for the local container', () => {
    const options = buildSequelizeOptions({
      ...settings,
      DB_TRUST_SERVER_CERTIFICATE: true,
    });

    expect(options.dialectOptions).toMatchObject({
      options: { trustServerCertificate: true },
    });
  });
});
