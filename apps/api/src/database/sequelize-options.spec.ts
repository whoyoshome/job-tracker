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
      options: { encrypt: true, trustServerCertificate: false, useUTC: true },
    });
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
