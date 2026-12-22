import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import type { Call, Output } from './command.ts';
import { renameVersion, versionCommands } from './versions.ts';

const v1 = `/** Version 1 of the API, served under /v1. */
export function v1(router: Router): void {
  router.get('/v10', {}, v1Handler);
}
`;

const api = `import { v1 } from './v1.ts';

export function api(app: App): void {
  app.version(1, v1);
}
`;

afterEach(() => {
  setSystemTime();
});

function projectWith(source: string): string {
  const root = mkdtempSync(join(tmpdir(), 'orbel-'));

  mkdirSync(join(root, 'routes'), { recursive: true });
  writeFileSync(join(root, 'routes/v1.ts'), v1);
  writeFileSync(join(root, 'routes/api.ts'), source);
  writeFileSync(join(root, '.prettierrc.json'), '{ "singleQuote": true, "printWidth": 120 }');
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'));

  return root;
}

function build(): never {
  throw new Error('not built');
}

type Given = Partial<Pick<Call, 'words' | 'options'>>;

test('a version comes with its test, on its own number', () => {
  const root = projectWith(api);

  writeFileSync(join(root, 'routes/v1.test.ts'), "import { v1 } from './v1.ts';\n\napp.version(1, v1);\n");

  expect(run(root, 'new').text).toStartWith('Created: routes/v2.ts\nCreated: routes/v2.test.ts\n');
  expect(read(root, 'routes/v2.test.ts')).toBe("import { v2 } from './v2.ts';\n\napp.version(2, v2);\n");
});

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

function read(root: string, path: string): string {
  return readFileSync(join(root, path), 'utf8');
}

test('the next version renames its function and its number, and nothing else', () => {
  expect(renameVersion(v1, 1)).toBe(
    v1.replace('Version 1', 'Version 2').replace('/v1.', '/v2.').replace('function v1(', 'function v2('),
  );
});

test('a new version is the copy of the last one, served beside it', () => {
  const root = projectWith(api);

  run(root, 'new');

  expect(run(root, 'new').value).toEqual({
    files: ['routes/v3.ts', 'routes/api.ts'],
    next: 'Change in routes/v3.ts only what breaks clients; v2 keeps working.',
  });
  expect(read(root, 'routes/v3.ts')).toContain('export function v3(router');
  expect(read(root, 'routes/api.ts')).toContain(
    '  app.version(1, v1);\n  app.version(2, v2);\n  app.version(3, v3);\n',
  );
  expect(read(root, 'routes/api.ts')).toContain("import { v2 } from './v2.ts';\nimport { v3 } from './v3.ts'");
});

test('the quotes of the project do not matter', () => {
  const root = projectWith(api.replaceAll("'", '"'));

  run(root, 'new');

  expect(read(root, 'routes/api.ts')).toContain("import { v2 } from './v2.ts'");
});

test('a version is deprecated from today, until its date', () => {
  const root = projectWith(api);

  setSystemTime(new Date('2026-12-21T10:00:00Z'));

  expect(run(root, 'deprecate', { words: ['1'] }).text).toEndWith(
    'Every v1 response now carries the Deprecation header.',
  );
  expect(read(root, 'routes/api.ts')).toContain("app.version(1, v1, { since: new Date('2026-12-21') });");
  expect(run(root, 'deprecate', { words: ['1'], options: { sunset: '2027-07-01' } }).text).toContain(
    'Sunset 2027-07-01.',
  );
  expect(read(root, 'routes/api.ts')).toContain(
    "app.version(1, v1, { since: new Date('2026-12-21'), sunset: new Date('2027-07-01') });",
  );
});

test.each([
  ['new', [], {}, 'imports and serves no such version'],
  ['deprecate', ['1'], {}, 'imports and serves no such version'],
  ['deprecate', [], {}, 'Give the version to deprecate'],
  ['deprecate', ['1'], { sunset: '2027-02-30' }, 'as YYYY-MM-DD'],
  ['deprecate', ['1'], { sunset: 'soon' }, 'as YYYY-MM-DD'],
])('%s %j with %j writes nothing when it cannot', (name, words, options, message) => {
  const root = projectWith('export const mine = 1;\n');
  const call = (): unknown => run(root, name, { words, options });

  expect(call).toThrow(message);
  expect(read(root, 'routes/api.ts')).toBe('export const mine = 1;\n');
});

test('a folder without a version has nothing to start from', () => {
  const call = (): unknown => run(mkdtempSync(join(tmpdir(), 'orbel-')), 'new');

  expect(call).toThrow('there is no version to start from');
});
