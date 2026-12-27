import { expect, test } from 'bun:test';

import { displayOf } from '../../src/log/display.ts';

const root = '/app';
const time = new Date(2026, 11, 27, 14, 5, 32);

class CardMissing extends Error {}

/** An error whose stack has these places. */
function failure(error: Error, ...places: readonly string[]): Error {
  error.stack = [`Error: ${error.message}`, ...places.map((place) => `    at pay (/app/${place})`)].join('\n');

  return error;
}

test('an error of a request is shown with its text, its places and its causes', () => {
  const cause = failure(new TypeError('No customer'), 'src/customers/customer.model.ts:7:3');
  const error = failure(
    new CardMissing('No card for ada@example.com', { cause }),
    'src/customers/customer.service.ts:48:13',
  );
  const answer = { status: 500, milliseconds: 3.1 };
  const request = { id: 'a', trace: null, method: 'GET', route: '/v1/customers/{id}', answer };
  const event = { time, message: 'internal error', level: 'error', origin: 'product', error } as const;

  expect(displayOf({ ...event, request, fields: { rank: 1 } }, root)).toBe(
    `14:05:32 ERROR internal error  GET /v1/customers/{id} 500 3.1 ms
  CardMissing: No card for ada@example.com
    src/customers/customer.service.ts:48:13
  TypeError: No customer
    src/customers/customer.model.ts:7:3
  rank: 1
`,
  );
});

test('what was thrown is shown, even when it is no error', () => {
  const event = { time, message: 'internal error', level: 'error', origin: 'unknown', error: 'no' } as const;
  const request = { id: 'a', trace: null, method: 'GET', route: '/v1/customers' };

  expect(displayOf({ ...event, request }, root)).toBe("14:05:32 ERROR internal error  GET /v1/customers\n  'no'\n");
});

test('what the log may not hold is shown beside the message', () => {
  const event = { time, message: 'serving', level: 'info', shown: 'http://127.0.0.1:8000' } as const;

  expect(displayOf(event, root)).toBe('14:05:32 INFO serving  http://127.0.0.1:8000\n');
});

test('what a line leaves out is named', () => {
  const event = { time, message: 'ada@example.com paid', level: 'info', fields: { email: 'ada@example.com' } } as const;

  expect(displayOf(event, root)).toBe(`14:05:32 INFO ada@example.com paid
  left out of the log: the message, which looks like it holds a value
  left out of the log: email, its name announces a secret or a personal value
`);
});

test('a text that a client sent gives no order to the terminal', () => {
  const error = failure(new Error('two\nlines \u001B[2J'));
  const event = { time, message: 'internal error', level: 'error', origin: 'unknown', error } as const;

  expect(displayOf(event, root)).toBe('14:05:32 ERROR internal error\n  Error: two\n  lines  [2J\n');
});
