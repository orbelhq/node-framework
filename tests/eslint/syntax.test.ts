import { expect, test } from 'bun:test';
import ts from 'typescript';

import { argumentsOf, isStartOf, keptIn, receiverOf, sourcesOf, valuesIn } from '../../src/eslint/syntax.ts';

function valuesOf(code: string): readonly ts.Node[] {
  return ts.createSourceFile('code.ts', code, ts.ScriptTarget.ES2024, true).statements.flatMap(valuesIn);
}

function textsOf(code: string): readonly string[] {
  return valuesOf(code).map((node) => node.getText());
}

test.each([
  ['const kept = app.database;', ['app', 'app.database']],
  ['let open;', ['open']],
  ['const { database: rows, database } = app;', ['rows', 'database', 'app']],
  ['function of(app: App, late = app): void {}', ['app', 'app']],
  ["give({ database, rows: app['database'] });", ['give', 'database', 'app', "app['database']"]],
  ['await new Users(rows);', ['Users', 'rows', 'new Users(rows)', 'await new Users(rows)']],
  ["import { a as b } from 'a'; export { b as c }; interface D { [key: string]: b }", []],
  ['const { a = b } = c;', ['a', 'b', 'c']],
  ["import { a } from 'a'; export { a }; interface B { a: typeof a } type C = typeof a;", []],
])('%s gets the values %p', (code, expected) => {
  expect(textsOf(code).map((text) => text.replace(/^(give)\(.*$/s, '$1()'))).toEqual(
    code.startsWith('give') ? [...expected, 'give()'] : expected,
  );
});

test.each([
  'one',
  '{ one }',
  '{ a: one }',
  '[one]',
  '(one)',
  'one!',
  'one satisfies App',
  'one ?? two',
  'a ? one : two',
  '...one',
  '{ ...one }',
])('the call gets %s', (given) => {
  const one = valuesOf(`give(${given}, two);`).find((node) => node.getText() === 'one');

  expect(one && receiverOf(one)?.expression.getText()).toBe('give');
});

test('what is called gets nothing, nor does a function around the value', () => {
  const [one] = valuesOf('one(two);');
  const inside = valuesOf('give(() => one);').find((node) => node.getText() === 'one');

  expect(one && receiverOf(one)).toBeUndefined();
  expect(one && isStartOf(one)).toBe(true);
  expect(inside && receiverOf(inside)).toBeUndefined();
  expect(inside && isStartOf(inside)).toBe(false);
});

test('an expression starts from what comes before it', () => {
  const last = valuesOf('(await app.open()).rows;').at(-1);

  expect(last && sourcesOf(last).map((node) => node.getText())).toEqual([
    '(await app.open())',
    'await app.open()',
    'app.open()',
    'app.open',
    'app',
  ]);
});

test('a class without parentheses gets no argument', () => {
  const [built] = valuesOf('new Users;').filter(ts.isNewExpression);

  expect(built && argumentsOf(built)).toEqual([]);
});

test('a constant keeps its functions and its classes, and not its value', () => {
  const file = ts.createSourceFile(
    'code.ts',
    'const a = once(b, () => c(() => d), class {});',
    ts.ScriptTarget.ES2024,
    true,
  );

  expect(keptIn(file).map((node) => node.getText())).toEqual(['() => c(() => d)', 'class {}']);
});
