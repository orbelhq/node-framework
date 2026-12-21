import { expect, test } from 'bun:test';

import { issuesOf, messagesByField, valueOf, within } from './outcome.ts';
import { refuse } from './schema.ts';

const refused = { issues: [{ path: 'city', message: 'is required' }] };

test('an outcome holds a value or issues', () => {
  expect([issuesOf({ value: 1 }), issuesOf(refused)]).toEqual([[], refused.issues]);
  expect([valueOf({ value: 1 }), valueOf(refused)]).toEqual([[1], []]);
});

test('the issues of a field are under its name', () => {
  expect(within('address', refused)).toEqual([{ path: 'address.city', message: 'is required' }]);
  expect(within('address', refuse('must be an object'))).toEqual([{ path: 'address', message: 'must be an object' }]);
});

test('each issue is a sentence under its field', () => {
  expect(messagesByField(within('address', refused))).toEqual({
    'address.city': ['The address.city field is required.'],
  });
});
