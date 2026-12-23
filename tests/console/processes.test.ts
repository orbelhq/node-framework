import { afterEach, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfig } from '../../src/config/index.ts';
import { App } from '../../src/http/index.ts';
import type { Call } from '../../src/console/command.ts';
import { processCommands, runProcess } from '../../src/console/processes.ts';
import { Logger } from '../../src/log/index.ts';

const path = process.env['PATH'];

afterEach(() => {
  process.env['PATH'] = path;
});

function stopServer(): void {
  process.emit('SIGTERM');
}

// The server says it is ready in its log: the process then gets the signal that stops it.
function build(): App {
  const stop = (): void => {
    setImmediate(stopServer);
  };

  return new App(createConfig({ port: 0, databaseUrl: 'sqlite::memory:', logger: new Logger('info', stop) }));
}

function callIn(root: string): Call {
  return { root, input: process.stdin, build, words: [], options: {}, print: () => undefined };
}

function runIn(root: string, name: string): unknown {
  return processCommands.find((command) => command.name === name)?.run(callIn(root));
}

test.each([
  ['up', 'compose up --build --detach --wait'],
  ['down', 'compose down'],
  ['logs', 'compose logs --follow'],
])('%s runs docker compose', (name, expected) => {
  const root = mkdtempSync(join(tmpdir(), 'orbel-'));

  writeFileSync(join(root, 'docker'), `#!/bin/sh\n[ "$*" = "${expected}" ] && exit 4\n`);
  chmodSync(join(root, 'docker'), 0o755);
  process.env['PATH'] = `${root}:${String(path)}`;

  expect(runIn(root, name)).toMatchObject({ code: 4 });
});

test('a program that is not installed says so', () => {
  const { code, output } = runProcess(tmpdir(), ['orbel-no-such-program'], 'pipe');

  expect(code).toBe(1);
  expect(output).toContain('orbel-no-such-program');
});

test('serve answers until a signal', async () => {
  expect(await runIn(tmpdir(), 'serve')).toEqual({ value: { stopped: true }, text: '' });
});
