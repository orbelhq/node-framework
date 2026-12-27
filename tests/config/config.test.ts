import { expect, spyOn, test } from 'bun:test';

import { createConfig, loadConfig } from '../../src/config/config.ts';

test('an empty environment gives a safe server on this computer', () => {
  expect(loadConfig({ PORT: '' })).toMatchObject({
    name: 'Orbel API',
    version: '1.0.0',
    debug: false,
    host: '127.0.0.1',
    port: 8000,
    databaseUrl: 'sqlite:storage/database.sqlite',
    cachePath: 'storage/cache',
    uploadPath: 'storage/uploads',
    sessionLifetime: 7200,
    sessionCookie: false,
  });
});

test('the environment gives each setting', () => {
  const environment = {
    APP_NAME: 'Shop',
    APP_VERSION: '2.1.0',
    HOST: '0.0.0.0',
    PORT: '80',
  };

  expect(loadConfig(environment)).toMatchObject({
    name: 'Shop',
    version: '2.1.0',
    host: '0.0.0.0',
    port: 80,
  });
});

test('the environment gives the level of the line of each request', () => {
  expect([loadConfig({}).accessLevel, loadConfig({ ACCESS_LOG_LEVEL: 'info' }).accessLevel]).toEqual(['debug', 'info']);
});

test('a project finds its own settings in the variables, without the empty ones', () => {
  expect(loadConfig({ PAYMENTS_URL: 'https://pay.test', MAIL_URL: '' }).variables).toEqual({
    PAYMENTS_URL: 'https://pay.test',
  });
  expect(createConfig().variables).toEqual({});
});

test('the environment says where the tables are', () => {
  expect(loadConfig({ DATABASE_URL: 'postgres://db/shop' }).databaseUrl).toBe('postgres://db/shop');
});

test('a replica of the database is read when the environment names one', () => {
  expect(loadConfig({ DATABASE_READ_URL: 'postgres://replica/shop' }).databaseReadUrl).toBe('postgres://replica/shop');
  expect(loadConfig({ DATABASE_READ_URL: '' }).databaseReadUrl).toBeUndefined();
});

test('the environment says where the uploads are kept', () => {
  expect(loadConfig({ UPLOAD_PATH: '/srv/uploads' }).uploadPath).toBe('/srv/uploads');
});

test('the environment says how the sessions are kept', () => {
  const environment = {
    CACHE_PATH: '/var/cache/api',
    SESSION_LIFETIME: '60',
    SESSION_COOKIE: 'true',
    IDEMPOTENCY_LIFETIME: '9',
  };

  expect(loadConfig(environment)).toMatchObject({
    cachePath: '/var/cache/api',
    idempotencyLifetime: 9,
    sessionLifetime: 60,
    sessionCookie: true,
  });
});

test('the environment says how often a job is tried, and how long it may hold its lease', () => {
  expect(loadConfig({})).toMatchObject({ jobMaxAttempts: 10, jobLease: 300 });
  expect(loadConfig({ JOB_MAX_ATTEMPTS: '3', JOB_LEASE: '60' })).toMatchObject({ jobMaxAttempts: 3, jobLease: 60 });
  expect(() => loadConfig({ JOB_MAX_ATTEMPTS: '0' })).toThrow('JOB_MAX_ATTEMPTS');
  expect(() => loadConfig({ JOB_LEASE: '0' })).toThrow('JOB_LEASE');
});

test('the environment says how long a worker sleeps', () => {
  expect(loadConfig({}).jobPollInterval).toBe(250);
  expect(loadConfig({ JOB_POLL_INTERVAL: '10' }).jobPollInterval).toBe(10);
  expect(() => loadConfig({ JOB_POLL_INTERVAL: '9' })).toThrow('JOB_POLL_INTERVAL');
  expect(() => loadConfig({ JOB_POLL_INTERVAL: '10001' })).toThrow('JOB_POLL_INTERVAL');
});

test('debug needs an environment that says it is no public server', () => {
  const debugIn = (environment: Record<string, string>): boolean =>
    loadConfig({ APP_DEBUG: 'true', ...environment }).debug;

  expect([debugIn({ APP_ENV: 'local' }), debugIn({ APP_ENV: 'production' }), debugIn({ APP_ENV: 'prod' })]).toEqual([
    true,
    false,
    false,
  ]);
});

test('the trusted proxies are a list', () => {
  const { trustedProxies } = loadConfig({ TRUSTED_PROXIES: '10.0.0.0/8, 192.168.1.10,' });

  expect(trustedProxies.clientAddress('192.168.1.10', '203.0.113.7')).toBe('203.0.113.7');
});

test('the hosts are a list of names and addresses, without a port scheme or path', () => {
  const load = (): unknown => loadConfig({ APP_HOSTS: 'https://api.example.com' });

  expect(loadConfig({ APP_HOSTS: 'api.example.com, 192.168.1.20' }).hosts).toEqual(['api.example.com', '192.168.1.20']);
  expect(loadConfig({}).hosts).toEqual([]);
  expect(load).toThrow('The APP_HOSTS field');
});

test('every wrong variable is named', () => {
  const load = (): unknown => loadConfig({ PORT: '99999', LOG_LEVEL: 'loud' });

  expect(load).toThrow(
    'The PORT field must be at most 65535. The LOG_LEVEL field must be one of: debug, info, warning, error.',
  );
});

test('the level warn has the name warning, that the error gives', () => {
  expect(loadConfig({ LOG_LEVEL: 'warning' }).logLevel).toBe('warning');
  expect(() => loadConfig({ ACCESS_LOG_LEVEL: 'warn' })).toThrow('one of: debug, info, warning, error.');
});

test.each(['APP_NAME', 'APP_VERSION', 'APP_ENV'])('%s fits in each line of the log', (name) => {
  expect(() => loadConfig({ [name]: 'a'.repeat(100) })).not.toThrow();
  expect(() => loadConfig({ [name]: 'a'.repeat(101) })).toThrow(`The ${name} field`);
  expect(() => loadConfig({ [name]: 'a\nb' })).toThrow(`The ${name} field`);
});

test('the log goes to the standard error unless the project says otherwise', () => {
  const written = spyOn(process.stderr, 'write').mockReturnValue(true);

  createConfig().writeLog('a line\n');

  expect(written).toHaveBeenCalledWith('a line\n');
  written.mockRestore();
});

test('a program gives the settings it needs', () => {
  expect(createConfig({ port: 0, logLevel: 'error' })).toMatchObject({ port: 0, logLevel: 'error', host: '127.0.0.1' });
  expect(createConfig().port).toBe(8000);
});

test('the server waits as long as the environment says, in seconds', () => {
  const environment = {
    READ_HEADER_TIMEOUT: '1',
    READ_TIMEOUT: '2',
    WRITE_TIMEOUT: '3',
    IDLE_TIMEOUT: '4',
    SHUTDOWN_TIMEOUT: '5',
  };

  expect(loadConfig(environment).timeouts).toEqual({ readHeader: 1, read: 2, write: 3, idle: 4, shutdown: 5 });
  expect(loadConfig({}).timeouts).toEqual({ readHeader: 10, read: 60, write: 60, idle: 120, shutdown: 10 });
  expect(() => loadConfig({ READ_TIMEOUT: '0' })).toThrow('READ_TIMEOUT');
});
