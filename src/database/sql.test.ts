import { expect, test } from 'bun:test';

import { checkName, fieldExpression, orderClause, toSql, whereClause } from './sql.ts';

test.each(['users"; DROP TABLE users', "a'b", '', '1a', 'a.b'])('%j is no name', (name) => {
  const check = (): string => checkName(name);

  expect(check).toThrow('is not a name of a table or a field');
});

test('a field is read from the document, but the id', () => {
  expect([checkName('venue_id'), fieldExpression('id'), fieldExpression('name')]).toEqual([
    'venue_id',
    'id',
    "json_extract(document, '$.name')",
  ]);
});

test('the values of a filter go in placeholders', () => {
  expect([whereClause([]), whereClause(['id', 'name'])]).toEqual([
    '',
    "WHERE id IS ? AND json_extract(document, '$.name') IS ?",
  ]);
});

test('a sort goes up, or down with a dash', () => {
  expect([orderClause('name'), orderClause('-id')]).toEqual([
    "ORDER BY json_extract(document, '$.name') ASC, id",
    'ORDER BY id DESC, id',
  ]);
});

test('a boolean is compared as SQLite reads it in JSON', () => {
  expect([toSql(true), toSql(false), toSql(null), toSql('a')]).toEqual([1, 0, null, 'a']);
});
