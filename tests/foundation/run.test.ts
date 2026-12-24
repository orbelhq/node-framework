import { once } from 'node:events';
import { setImmediate, setTimeout } from 'node:timers/promises';
import { afterEach, expect, mock, spyOn, test } from 'bun:test';

import { type Config, createConfig } from '../../src/config/index.ts';
import { type Connection, Database } from '../../src/database/index.ts';
import { App } from '../../src/http/index.ts';
import { route, type RouteList } from '../../src/routing/index.ts';
import { testConfig } from '../../src/testing/index.ts';
import { listen, prune, run, shutdown } from '../../src/foundation/run.ts';
import { Logger } from '../../src/log/index.ts';

const { driver: sqlite } = new Database('sqlite::memory:');
const cut = Promise.withResolvers<unknown>();
const slow = Promise.withResolvers<Response>();

function waitingRoutes(): RouteList {
  return [
    route.get('/slow').handle(() => slow.promise),
    route.get('/never').handle(({ request }) => {
      cut.resolve(once(request.signal, 'abort'));

      return Promise.withResolvers<Response>().promise;
    }),
  ];
}

function newApp(lines: string[], settings: Partial<Config> = {}): App {
  const logger = new Logger('info', (line) => lines.push(line));
  const app = new App(createConfig({ port: 0, databaseUrl: 'sqlite::memory:', logger, ...settings }));

  app.version(1, waitingRoutes);

  return app;
}

// The application writes the URL it listens on in the first line of its log.
function urlIn(lines: readonly string[]): string {
  return (JSON.parse(String(lines[0])) as { url: string }).url;
}

async function started(running: Promise<void>): Promise<() => Promise<void>> {
  const before = process.listenerCount('SIGTERM');

  while (process.listenerCount('SIGTERM') === before) await setImmediate();

  return () => running;
}

test('the process serves until a signal, then closes the application', async () => {
  const lines: string[] = [];
  const app = newApp(lines);
  const stopped = await started(run(app));

  expect((await fetch(`${urlIn(lines)}/health`)).status).toBe(200);
  process.emit('SIGTERM');
  await stopped();
  expect(lines.at(-1)).toContain('shutting down');
  expect([process.listenerCount('SIGTERM'), process.listenerCount('SIGINT')]).toEqual([0, 0]);
});

test('a request in flight finishes before the server closes', async () => {
  const lines: string[] = [];
  const server = await listen(newApp(lines));
  const answer = fetch(`${urlIn(lines)}/v1/slow`);

  await once(server, 'request');

  const closed = shutdown(server, 10_000);

  slow.resolve(new Response('done'));

  expect(await (await answer).text()).toBe('done');
  await closed;
});

test('a request that never finishes is cut after the time to stop, which its signal says', async () => {
  const lines: string[] = [];
  const server = await listen(newApp(lines));
  const answer = fetch(`${urlIn(lines)}/v1/never`).catch(() => 'cut');

  await once(server, 'request');
  await shutdown(server, 10);

  expect(await answer).toBe('cut');
  await cut.promise;
});

test('an error that nobody caught lets a request in flight finish, then the process exits with 1', async () => {
  const lines: string[] = [];
  const held = Promise.withResolvers<Response>();
  const app = newApp(lines).version(2, () => [route.get('/held').handle(() => held.promise)]);
  const exit = spyOn(process, 'exit').mockReturnValue(undefined as never);
  const stopped = await started(run(app));
  const answer = fetch(`${urlIn(lines)}/v2/held`);

  await setTimeout(50);
  process.emit('unhandledRejection', new Error('nobody waits'), Promise.resolve());
  held.resolve(new Response('done'));
  await stopped();

  expect([await (await answer).text(), exit.mock.calls]).toEqual(['done', [[1]]]);
  expect(JSON.parse(String(lines[1]))).toMatchObject({ level: 'error', error: { message: 'nobody waits' } });
});

/** A database that answers, and never closes. */
function openStuck(): Connection {
  const { dialect, runScript } = sqlite.open('sqlite::memory:');
  const driver = dialect.createDriver();
  const stuck = Object.assign(driver, { destroy: () => Promise.withResolvers<undefined>().promise });

  return { dialect: Object.assign(dialect, { createDriver: () => stuck }), runScript };
}

test('a database that does not close its connections does not hold the process', async () => {
  const stopped = Promise.withResolvers<unknown>();
  const lines: string[] = [];
  const logger = new Logger('info', (line) => lines.push(line));
  const config = createConfig({ port: 0, databaseUrl: 'stuck:', logger });
  const app = new App(config, [{ ...sqlite, schemes: ['stuck'], open: openStuck }]);

  spyOn(process, 'exit').mockImplementation(stopped.resolve as typeof process.exit);
  await started(run(app));
  process.emit('SIGTERM');

  expect(await stopped.promise).toBe(1);
  expect(lines.at(-1)).toContain('the process stops without it');
});

afterEach(() => {
  mock.restore();
});

test('a port already taken is an error of the start', async () => {
  const lines: string[] = [];
  const server = await listen(newApp(lines));

  await expect(listen(newApp([], { port: Number(new URL(urlIn(lines)).port) }))).rejects.toThrow();
  await shutdown(server, 10_000);
});

test('debug on every network is a warning', async () => {
  const lines: string[] = [];

  await shutdown(await listen(newApp(lines, { host: '0.0.0.0', debug: true })), 10_000);

  expect(urlIn(lines)).toStartWith('http://0.0.0.0:');
  expect(lines[1]).toContain('APP_DEBUG');
});

test('the cache loses what is over, and one that fails is a warning', async () => {
  const warned = Promise.withResolvers<string>();
  const logger = new Logger('info', warned.resolve);
  const app = new App(testConfig({ cachePath: import.meta.path, logger }));

  prune(app);
  expect(await warned.promise).toContain('what has expired cannot be removed');
});

test('the server waits for a client as long as the settings say', async () => {
  const timeouts = { readHeader: 90, read: 30, write: 3, idle: 4, shutdown: 5 };
  const server = await listen(newApp([], { timeouts }));

  // The headers are a part of the request: they never have more time than the whole of it.
  expect(server).toMatchObject({ headersTimeout: 30_000, requestTimeout: 30_000, keepAliveTimeout: 4000 });
  await shutdown(server, 10);
});
