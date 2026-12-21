import { expect, test } from 'bun:test';

import { boolean, oneOf } from './choice.ts';
import { refuse } from './schema.ts';

test('a boolean is true or false, never a text', () => {
  expect([true, false, 'true', 1].map((value) => boolean().check(value))).toEqual([
    { value: true },
    { value: false },
    refuse('must be a boolean'),
    refuse('must be a boolean'),
  ]);
  expect(boolean().jsonSchema()).toEqual({ type: 'boolean' });
});

test('a text of a query string is read as a boolean', () => {
  expect([['true'], ['1'], ['false'], ['0'], ['yes'], []].map((texts) => boolean().read(texts))).toEqual([
    true,
    true,
    false,
    false,
    'yes',
    '',
  ]);
});

test('a choice is one of its texts', () => {
  const status = oneOf('draft', 'published');

  expect([status.check('draft'), status.check('gone')]).toEqual([
    { value: 'draft' },
    refuse('must be one of: draft, published'),
  ]);
  expect(status.jsonSchema()).toEqual({ type: 'string', enum: ['draft', 'published'] });
});
