import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { expect, test } from 'bun:test';

import { orbelRules } from '../../src/eslint/lines.ts';

const linter = new Linter();

function messagesOf(code: string): readonly string[] {
  const messages = linter.verify(code, {
    plugins: orbelRules,
    languageOptions: { parser: tseslint.parser },
    rules: { 'orbel/max-lines-per-function': ['error', { max: 4 }] },
  });

  return messages.map(({ message }) => message);
}

const routes = `[
  show,
  create,
  change,
]`;

const refused = (lines: number): string =>
  `This function has ${String(lines)} lines, the most is 4 (AGENTS.md, Limits).`;

test('every line of a function counts, comments and blank ones too', () => {
  expect(messagesOf('function run() {\n  a();\n  b();\n}')).toEqual([]);
  expect(messagesOf('function run() {\n  a();\n\n  // b\n}')).toEqual([refused(5)]);
  expect(messagesOf('const run = () => {\n  a();\n\n  // b\n};')).toEqual([refused(5)]);
  expect(messagesOf('class Job {\n  run() {\n    a();\n\n    // b\n  }\n}')).toEqual([refused(5)]);
});

test('the lines of a list of routes do not count, and those around it do', () => {
  expect(messagesOf(`function users(): RouteList {\n  return ${routes};\n}`)).toEqual([]);
  expect(messagesOf('function users(): RouteList {\n  a();\n  b();\n  return [show];\n}')).toEqual([refused(5)]);
  expect(messagesOf(`const users = (): RouteList => ${routes};`)).toEqual([]);
  expect(messagesOf(`function users(): RouteList {\n  a();\n  b();\n  c();\n\n  return ${routes};\n}`)).toEqual([
    refused(8),
  ]);
});

test.each([
  ['a list of anything else', `function users() {\n  return ${routes};\n}`, 7],
  [
    'a list with a function in it',
    `function users(): RouteList {\n  return ${routes.replace('show', '() => show')};\n}`,
    7,
  ],
  ['a list that is not the answer', `function users(): RouteList {\n  const all = ${routes};\n  return all;\n}`, 8],
  ['a list in a block', `function users(): RouteList {\n  if (a) return ${routes};\n}`, 7],
])('the lines of %s count', (_case, code, lines) => {
  expect(messagesOf(code)).toEqual([refused(lines)]);
});
