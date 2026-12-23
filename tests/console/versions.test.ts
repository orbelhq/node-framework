import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import type { Call, Output } from '../../src/console/command.ts';
import { addDomain, versionCommands } from '../../src/console/versions.ts';

const api = `/** Version 1 of the API, served under /v1. */
const v1 = [
  // The users are open to anyone.
  usersRoutes,
  productsRoutes, // Until June.
];

export function api(config: Config): App {
  return new App(config)
    .use(throttle({ requests: 60, seconds: 60 }))
    .version(1, ...v1)
    .seeds(seedUsers);
}
`;

afterEach(() => {
  setSystemTime();
});

function projectWith(source: string): string {
  const root = mkdtempSync(join(tmpdir(), 'orbel-'));
  const files = { 'bootstrap/routes.ts': source, '.prettierrc.json': '{ "singleQuote": true, "printWidth": 120 }' };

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
    input: process.stdin,
    build,
    words: [],
    options: {},
    print: () => undefined,
    ...given,
  }) as Output;
}

function readRoutes(root: string): string {
  return readFileSync(join(root, 'bootstrap/routes.ts'), 'utf8');
}

test('a new version lists the domains of the last one, and is served after it', () => {
  const root = projectWith(api);

  run(root, 'new');

  expect(run(root, 'new').value).toEqual({
    files: ['bootstrap/routes.ts'],
    next: 'In the list v3, replace only the routes of the domains that break clients; v2 keeps working.',
  });

  const first = api.slice(0, api.indexOf('export'));
  const second = first.replace('Version 1', 'Version 2').replace('const v1', 'const v2');

  expect(readRoutes(root)).toContain(second.replace('/v1.', '/v2: the routes of each domain.'));
  expect(readRoutes(root)).toContain(
    '    .version(1, ...v1)\n    .version(2, ...v2)\n    .version(3, ...v3)\n    .seeds(seedUsers);\n',
  );
});

test.each([
  ['[]', '[\nc]'],
  ['[a]', '[a\n, c]'],
  ['[a, b,]', '[a, b,\nc]'],
  ['[\n  a,\n  b, // Last, for now\n]', '[\n  a,\n  b, // Last, for now\nc]'],
  ['[a /* one, two, */]', '[a /* one, two, */\n, c]'],
])('a domain goes at the end of the list %s', (list, written) => {
  expect(addDomain(`const v1: readonly Routes[] = ${list};`, 1, 'c')).toBe(`const v1: readonly Routes[] = ${written};`);
});

test('a version is deprecated from today, until its date', () => {
  const root = projectWith(api);

  setSystemTime(new Date('2026-12-21T10:00:00Z'));

  expect(run(root, 'deprecate', { words: ['1'] }).text).toEndWith(
    'Every v1 response now carries the Deprecation header.',
  );
  expect(readRoutes(root)).toContain(
    "    .version(1, ...v1)\n    .deprecate(1, { since: new Date('2026-12-21') })\n    .seeds(",
  );
  expect(run(root, 'deprecate', { words: ['1'], options: { sunset: '2027-07-01' } }).text).toContain(
    'Sunset 2027-07-01.',
  );
  expect(readRoutes(root)).toContain(
    "...v1)\n    .deprecate(1, { since: new Date('2026-12-21'), sunset: new Date('2027-07-01') })\n    .seeds(",
  );
});

test('a version that was deprecated keeps the day that its clients read', () => {
  const root = projectWith(api);

  setSystemTime(new Date('2026-12-21T10:00:00Z'));
  run(root, 'deprecate', { words: ['1'] });
  setSystemTime(new Date('2027-01-05T10:00:00Z'));
  run(root, 'deprecate', { words: ['1'], options: { sunset: '2027-07-01' } });

  expect(readRoutes(root)).toContain("{ since: new Date('2026-12-21'), sunset: new Date('2027-07-01') }");
});

test.each([
  ['new', {}, 'has no such version'],
  ['deprecate', { words: ['1'] }, 'has no such version'],
  ['deprecate', {}, 'Give the version to deprecate'],
  ['deprecate', { words: ['1'], options: { sunset: '2027-02-30' } }, 'as YYYY-MM-DD'],
  ['deprecate', { words: ['1'], options: { sunset: 'soon' } }, 'as YYYY-MM-DD'],
  ['deprecate', { words: ['1'], options: { sunset: '2020-01-01' } }, 'must stop answering after today'],
])('%s with %j writes nothing when it cannot', (name, given, message) => {
  const root = projectWith('export const mine = 1;\n');
  const call = (): unknown => run(root, name, given);

  expect(call).toThrow(message);
  expect(readRoutes(root)).toBe('export const mine = 1;\n');
});

test('a folder without an API is refused', () => {
  const call = (): unknown => run(mkdtempSync(join(tmpdir(), 'orbel-')), 'new');

  expect(call).toThrow('run the command at the root of the project');
});
