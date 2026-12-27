import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import type { Call, Output } from '../../src/console/command.ts';
import { versionCommands } from '../../src/console/versions.ts';

const api = `export function api(config: Config): App {
  return new App(config, [postgres()])
    .use(throttle({ requests: 60, seconds: 60 }))
    .seeds(seedUsers);
}
`;

afterEach(() => {
  setSystemTime();
});

function projectWith(source: string): string {
  const root = mkdtempSync(join(tmpdir(), 'orbel-'));
  const files = { 'bootstrap/app.ts': source, '.prettierrc.json': '{ "singleQuote": true, "printWidth": 120 }' };

  mkdirSync(join(root, 'bootstrap'), { recursive: true });
  Object.entries(files).forEach(([path, content]) => {
    writeFileSync(join(root, path), content);
  });
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'));

  return root;
}

function build(): never {
  throw new Error('not built');
}

type Given = Partial<Pick<Call, 'words' | 'options'>>;

function run(root: string, name: string, given: Given = {}): Output {
  const [command] = versionCommands.filter((known) => known.name === `version ${name}`);

  return command?.run({
    root,
    source: import.meta.dirname,
    input: process.stdin,
    build,
    words: [],
    options: {},
    print: () => undefined,
    ...given,
  }) as Output;
}

function readApp(root: string): string {
  return readFileSync(join(root, 'bootstrap/app.ts'), 'utf8');
}

test('a new version is opened before every other line of the project', () => {
  const root = projectWith(api);

  run(root, 'new');
  expect(readApp(root)).toContain('new App(config, [postgres()])\n    .versions(2)\n    .use(');

  expect(run(root, 'new').value).toEqual({
    files: ['bootstrap/app.ts'],
    next:
      'v3 answers as v2. For a domain that breaks its clients, export usersRoutesV3 in user.routes.ts, or ' +
      'ordersModuleV3 in order.module.ts.',
  });
  expect(readApp(root)).toBe(api.replace('    .use(', '    .versions(3)\n    .use('));
});

test('a version is deprecated from today, until its date', () => {
  const root = projectWith(api);

  setSystemTime(new Date('2026-12-21T10:00:00Z'));

  expect(run(root, 'deprecate', { words: ['1'] }).text).toEndWith(
    'Every v1 response now carries the Deprecation header.',
  );
  expect(readApp(root)).toContain("[postgres()])\n    .deprecate(1, { since: new Date('2026-12-21') })\n    .use(");
  expect(run(root, 'deprecate', { words: ['1'], options: { sunset: '2027-07-01' } }).text).toContain(
    'Sunset 2027-07-01.',
  );
  expect(readApp(root)).toContain(
    "[postgres()])\n    .deprecate(1, { since: new Date('2026-12-21'), sunset: new Date('2027-07-01') })\n    .use(",
  );
});

test('a version is deprecated after the line that opens the versions', () => {
  const root = projectWith(api);

  setSystemTime(new Date('2026-12-21T10:00:00Z'));
  run(root, 'new');
  run(root, 'deprecate', { words: ['2'] });
  run(root, 'deprecate', { words: ['1'] });

  expect(readApp(root)).toContain(
    "    .versions(2)\n    .deprecate(1, { since: new Date('2026-12-21') })\n    .deprecate(2, { since:",
  );
});

test('a version that was deprecated keeps the day that its clients read', () => {
  const root = projectWith(api);

  setSystemTime(new Date('2026-12-21T10:00:00Z'));
  run(root, 'deprecate', { words: ['1'] });
  setSystemTime(new Date('2027-01-05T10:00:00Z'));
  run(root, 'deprecate', { words: ['1'], options: { sunset: '2027-07-01' } });

  expect(readApp(root)).toContain("{ since: new Date('2026-12-21'), sunset: new Date('2027-07-01') }");
});

test('the date of a version that was deprecated is kept as it is written', () => {
  const since = 'since: new Date(Date.UTC(2026, 0, 1))';
  const root = projectWith(api.replace('    .use(', `    .deprecate(1, { ${since} })\n    .use(`));

  run(root, 'deprecate', { words: ['1'], options: { sunset: '2099-07-01' } });

  expect(readApp(root)).toBe(
    api.replace('    .use(', `    .deprecate(1, { ${since}, sunset: new Date('2099-07-01') })\n    .use(`),
  );
});

test('the comments of the project are left as they are', () => {
  const comment = "/** Not `.versions(7)`. */\n// Built with new App(config), then the 'middlewares.\n";
  const link = "const link = 'https://example.com/a';\n";
  const root = projectWith(comment + link + api);

  run(root, 'new');

  expect(readApp(root)).toBe(comment + link + api.replace('    .use(', '    .versions(2)\n    .use('));
});

test.each([
  ['new', {}, 'has no new App(...): write .'],
  ['deprecate', { words: ['1'] }, 'has no new App(...): write .'],
  ['deprecate', { words: ['2'] }, 'The version 2 is not open: the last one is 1.'],
  ['deprecate', {}, 'Give the version to deprecate'],
  ['deprecate', { words: ['1'], options: { sunset: '2027-02-30' } }, 'as YYYY-MM-DD'],
  ['deprecate', { words: ['1'], options: { sunset: 'soon' } }, 'as YYYY-MM-DD'],
  ['deprecate', { words: ['1'], options: { sunset: '2020-01-01' } }, 'must stop answering after today'],
])('%s with %j writes nothing when it cannot', (name, given, message) => {
  const root = projectWith('export const mine = 1;\n');
  const call = (): unknown => run(root, name, given);

  expect(call).toThrow(message);
  expect(readApp(root)).toBe('export const mine = 1;\n');
});

test('a folder without an API is refused', () => {
  const call = (): unknown => run(mkdtempSync(join(tmpdir(), 'orbel-')), 'new');

  expect(call).toThrow('run the command at the root of the project');
});
