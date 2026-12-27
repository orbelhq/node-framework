import { expect, test } from 'bun:test';

import { type LogFields, writableFields } from '../../src/log/fields.ts';

test('simple values are written under names in snake_case', () => {
  const fields = { order_id: 42, waited_ms: 1.5, state: 'waiting', paid: true, coupon: null, step2: '' };

  expect(writableFields(fields)).toEqual(fields);
});

const names = ['orderId', 'order-id', 'Order', '_order', 'a'.repeat(51), 'email', 'customer_phone', 'api_key', 'url'];

test.each(names)('the name %s is left out, and the others stay', (name) => {
  expect(writableFields({ [name]: 'redacted', order_id: 42 })).toEqual({ order_id: 42 });
});

const values: readonly (readonly [string, unknown])[] = [
  ['an email address', 'ada@example.com'],
  ['a phone number', '0612345678'],
  ['a text of two lines', 'two\nlines'],
  ['a text that is too long', 'a'.repeat(501)],
  ['a number that JSON does not hold', Number.NaN],
  ['a big integer', 1n],
  ['an object', { id: 42 }],
  ['a list', [42]],
  ['a date', new Date(0)],
  ['nothing', undefined],
];

test.each(values)('%s is left out, and the other fields stay', (_case, value) => {
  const given = { customer: value, order_id: 42 } as LogFields;

  expect(writableFields(given)).toEqual({ order_id: 42 });
});

test('a line without a field that it may hold has none', () => {
  expect([writableFields({}), writableFields({ email: 'redacted' })]).toEqual([null, null]);
});

test('a line holds the first 20 fields that it may hold', () => {
  const many = Object.fromEntries(Array.from({ length: 25 }, (_, rank) => [`field_${String(rank)}`, rank]));
  const written = Object.keys(writableFields({ email: 'redacted', ...many }) ?? {});

  expect([written.length, written.at(0), written.at(-1)]).toEqual([20, 'field_0', 'field_19']);
});
