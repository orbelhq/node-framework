import { once } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import { expect, test } from 'bun:test';

import { type Config, createConfig, Logger } from '../../src/config/index.ts';
import { App } from '../../src/http/index.ts';
import { route, type RouteList } from '../../src/routing/index.ts';
import { testConfig } from '../../src/testing/index.ts';
import { listen, pruneCache, run, shutdown } from '../../src/server/run.ts';

const slow = Promise.withResolvers<Response>();

function waitingRoutes(): RouteList {
  return [
    route.get('/slow').handle(() => slow.promise),
    route.get('/never').handle(() => Promise.withResolvers<Response>().promise),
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
  expect([process.listenerCount('SIGTERM'), process.listenerCount('SIGINT')]).toEqual([0, 0]);
});

test('a request in flight finishes before the server closes', async () => {
  const lines: string[] = [];
  const server = await listen(newApp(lines));
  const answer = fetch(`${urlIn(lines)}/v1/slow`);

  await once(server, 'request');

  const closed = shutdown(server);

  slow.resolve(new Response('done'));

  expect(await (await answer).text()).toBe('done');
  await closed;
});

test('a request that never finishes is cut after the time to stop', async () => {
  const lines: string[] = [];
  const server = await listen(newApp(lines));
  const answer = fetch(`${urlIn(lines)}/v1/never`).catch(() => 'cut');

  await once(server, 'request');
  await shutdown(server, 10);

  expect(await answer).toBe('cut');
});

test('a port already taken is an error of the start', async () => {
  const lines: string[] = [];
  const server = await listen(newApp(lines));

  await expect(listen(newApp([], { port: Number(new URL(urlIn(lines)).port) }))).rejects.toThrow();
  await shutdown(server);
});

test('debug on every network is a warning', async () => {
  const lines: string[] = [];

  await shutdown(await listen(newApp(lines, { host: '0.0.0.0', debug: true })));

  expect(urlIn(lines)).toStartWith('http://0.0.0.0:');
  expect(lines[1]).toContain('APP_DEBUG');
});

test('the cache loses what is over, and one that fails is a warning', async () => {
  const warned = Promise.withResolvers<string>();
  const logger = new Logger('info', warned.resolve);
  const app = new App(testConfig({ cachePath: import.meta.path, logger }));

  pruneCache(app);
  expect(await warned.promise).toContain('the cache cannot be pruned');
});
