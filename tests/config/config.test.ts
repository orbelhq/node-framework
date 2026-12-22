import { expect, test } from 'bun:test';

import { createConfig, loadConfig } from '../../src/config/config.ts';
import { Logger } from '../../src/config/logger.ts';

test('an empty environment gives a safe server on this computer', () => {
  expect(loadConfig({ PORT: '' })).toMatchObject({
    name: 'Orbel API',
    version: '1.0.0',
    debug: false,
    host: '127.0.0.1',
    port: 8000,
    storagePath: 'storage/data',
    storesInDatabase: false,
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

test('the environment says where the tables are', () => {
  const environment = { STORAGE_PATH: '/var/lib/api', STORAGE_DRIVER: 'database', DATABASE_URL: 'sqlite:a.sqlite' };

  expect(loadConfig(environment)).toMatchObject({
    storagePath: '/var/lib/api',
    storesInDatabase: true,
    databaseUrl: 'sqlite:a.sqlite',
  });
});

test('the environment says where the uploads are kept', () => {
  expect(loadConfig({ UPLOAD_PATH: '/srv/uploads' }).uploadPath).toBe('/srv/uploads');
});

test('the environment says how the sessions are kept', () => {
  const environment = { CACHE_PATH: '/var/cache/api', SESSION_LIFETIME: '60', SESSION_COOKIE: 'true' };

  expect(loadConfig(environment)).toMatchObject({
    cachePath: '/var/cache/api',
    sessionLifetime: 60,
    sessionCookie: true,
  });
});

test('debug needs an environment that says it is not production', () => {
  const debugIn = (environment: Record<string, string>): boolean =>
    loadConfig({ APP_DEBUG: 'true', ...environment }).debug;

  expect([debugIn({ APP_ENV: 'local' }), debugIn({ APP_ENV: 'production' }), debugIn({})]).toEqual([
    true,
    false,
    false,
  ]);
});

test('the trusted proxies are a list', () => {
  const { trustedProxies } = loadConfig({ TRUSTED_PROXIES: '10.0.0.0/8, 192.168.1.10,' });

  expect(trustedProxies.clientAddress('192.168.1.10', '203.0.113.7')).toBe('203.0.113.7');
});

test('every wrong variable is named', () => {
  const load = (): unknown => loadConfig({ PORT: '99999', LOG_LEVEL: 'loud' });

  expect(load).toThrow(
    'The PORT field must be at most 65535. The LOG_LEVEL field must be one of: debug, info, warn, error.',
  );
});

test('a program gives the settings it needs', () => {
  const logger = new Logger('error');

  expect(createConfig({ port: 0, logger })).toMatchObject({ port: 0, logger, host: '127.0.0.1' });
  expect(createConfig().port).toBe(8000);
});
