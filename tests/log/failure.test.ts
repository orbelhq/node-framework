import { expect, test } from 'bun:test';

import { describeFailure, factsOf } from '../../src/log/failure.ts';

const root = process.cwd();

class CardMissing extends Error {}

class NamedRefusal extends Error {
  override readonly name = 'PaymentRefused';
}

/** The error with other members, as a driver or Node.js adds them. */
function withFacts(error: Error, facts: object): Error {
  return Object.assign(error, facts);
}

const types: readonly (readonly [string, unknown, string])[] = [
  ['a class that has no name of its own', new CardMissing('no'), 'CardMissing'],
  ['a name that the class gives', new NamedRefusal('no'), 'PaymentRefused'],
  ['a type of the language', new TypeError('no'), 'TypeError'],
  ['a class without a name', new (class extends Error {})('no'), 'Error'],
  ['a name that holds a text', withFacts(new RangeError('no'), { name: 'no user for ada@example.com' }), 'RangeError'],
  ['a text that was thrown', 'ada@example.com', 'string'],
];

test.each(types)('the type of an error: %s', (_case, error, type) => {
  expect(describeFailure(error, root)).toMatchObject({ type });
});

test('an error is told by its type, its code and its places, never by its text', () => {
  const error = withFacts(new Error('No card for ada@example.com'), {
    code: 'ECONNREFUSED',
    detail: 'ada@example.com',
  });
  const told = describeFailure(error, root);

  expect(Object.keys(told)).toEqual(['type', 'code', 'places', 'cause']);
  expect(told).toMatchObject({ type: 'Error', code: 'ECONNREFUSED', cause: null });
  expect(told.places[0]).toStartWith('tests/log/failure.test.ts:');
  expect(JSON.stringify(told)).not.toContain('ada');
});

test.each([['Key (id)=(42)'], [42], ['a'.repeat(51)], [undefined]])('the code %p is left out', (code) => {
  expect(describeFailure(withFacts(new Error('no'), { code }), root).code).toBeNull();
});

test('an error whose members have another type is told too', () => {
  const broken = withFacts(new AggregateError([]), { stack: 42, name: Symbol('no'), message: undefined, errors: 42 });

  expect(describeFailure(broken, root)).toEqual({ type: 'AggregateError', code: null, places: [], cause: null });
});

test('the causes are told three deep, even when an error is its own cause', () => {
  const loop = new Error('loop');

  loop.cause = loop;

  expect(JSON.stringify(describeFailure(loop, root)).match(/"type":"Error"/g)).toHaveLength(4);
  expect(describeFailure(new Error('no', { cause: 'ada@example.com' }), root).cause).toBeNull();
});

test('the first of several errors is the cause, unless there is one', () => {
  const several = [new TypeError('first'), new RangeError('second')];

  expect(describeFailure(new AggregateError(several, 'all'), root).cause?.type).toBe('TypeError');
  expect(describeFailure(new AggregateError([], 'none'), root).cause).toBeNull();
  expect(describeFailure(new AggregateError(several, 'all', { cause: new CardMissing('no') }), root).cause?.type).toBe(
    'CardMissing',
  );
});

test('the table and the constraint of a refusal are told, however deep it is', () => {
  const refused = withFacts(new Error('duplicate'), { table: 'users', constraint: 'users_email_key', detail: 'Ada' });

  expect(factsOf(new Error('no', { cause: refused }))).toEqual({ table: 'users', constraint: 'users_email_key' });
  expect([factsOf(undefined), factsOf('text'), factsOf(new Error('no'))]).toEqual([{}, {}, {}]);
});
