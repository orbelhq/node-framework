import { expect, test } from 'bun:test';

import { tableWords } from '../../src/console/columns.ts';
import { type Field, parseFields } from '../../src/console/fields.ts';
import { fieldsOf } from '../../src/console/schema.ts';

const time = { type: 'string', format: 'date-time' };
const list = { type: 'array', items: { type: 'integer' } };

test('a table whose columns hold the fields as they are names them', () => {
  expect(tableWords('Seat', parseFields(['name:string', 'rank:integer']))).toEqual({
    kysely: 'Generated',
    types: '  readonly name: string;\n  readonly rank: number;',
    absent: '',
    created: 'params',
    writers:
      "function columnsOf(row: Omit<Seat, 'id'>) {\n  return {\n    name: row.name,\n    rank: row.rank,\n  };\n}",
  });
});

test('a time is written as a Date and a JSON as its text, and a field left out as NULL', () => {
  const fields = fieldsOf({ required: ['held_at', 'tags'], properties: { held_at: time, tags: list, seen_at: time } });
  const { kysely, types, absent, created, writers } = tableWords('Seat', fields);

  expect([kysely, created]).toEqual(['ColumnType, Generated', '{ ...absent, ...params }']);
  expect(absent).toContain('const absent = { seen_at: null };\n');
  expect(types?.split('\n')).toEqual([
    '  readonly held_at: ColumnType<string, Date, Date>;',
    '  readonly tags: ColumnType<(number)[], string, string>;',
    '  readonly seen_at: ColumnType<string | null, Date | null, Date | null>;',
  ]);
  expect(writers).toContain('    held_at: new Date(row.held_at),\n    tags: JSON.stringify(row.tags),\n');
  expect(writers).toContain('    seen_at: row.seen_at === null ? null : new Date(row.seen_at),\n');
});

test('many fields are shared between functions that a project may have', () => {
  const names = Array.from({ length: 18 }, (_none, rank) => `field_${String(rank)}`);
  const plain = parseFields(names.map((name) => `${name}:string`));
  const nullable = fieldsOf({ properties: Object.fromEntries(names.slice(0, 5).map((name) => [name, time])) });

  const writersOf = (fields: readonly Field[]): string => String(tableWords('Seat', fields)['writers']);
  const heights = writersOf(plain)
    .split('\n\n')
    .map((written) => written.split('\n').length);

  expect(heights).toEqual([20, 6, 6]);
  expect(writersOf(nullable).split('function columnsOfPart2(')[1]?.split(' ? ')).toHaveLength(2);
});
