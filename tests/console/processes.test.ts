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
const lines: string[] = [];

afterEach(() => {
  process.env['PATH'] = path;
  lines.length = 0;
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
  return { root, input: process.stdin, build, words: [], options: {}, print: (line) => lines.push(line) };
}

function runIn(root: string, name: string): unknown {
  return processCommands.find((command) => command.name === name)?.run(callIn(root));
}

function projectWith(scripts: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), 'orbel-'));

  writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts }));

  return root;
}

const passing = { format: 'true', types: 'true', lint: 'true', guard: 'true', test: 'true', audit: 'true' };

test('a check passes when each of its steps does', () => {
  expect(runIn(projectWith(passing), 'check')).toMatchObject({ value: { passed: true }, code: 0 });
  expect(lines).toEqual(['✓ format', '✓ types', '✓ lint', '✓ guard', '✓ test', '✓ audit']);
});

test('a step that fails shows its output, and the next ones still run', () => {
  const checked = runIn(projectWith({ ...passing, types: 'echo wrong type; exit 3' }), 'check');

  expect(checked).toMatchObject({ value: { passed: false, steps: { 1: { passed: false } } }, code: 1 });
  expect(lines).toHaveLength(6);
  expect(lines[1]).toStartWith('✗ types\n');
  expect(lines[1]).toContain('wrong type');
});

test.each([
  ['up', 'compose up --build --detach --wait'],
  ['down', 'compose down'],
  ['logs', 'compose logs --follow'],
])('%s runs docker compose', (name, expected) => {
  const root = projectWith({});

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
