import { expect, test } from 'bun:test';

import type { Problem } from '../../src/problem/index.ts';
import { type ProblemRule, Problems } from '../../src/http/problems.ts';

class OrderError extends Error {}
class OrderClosed extends OrderError {}
class OrderPaid extends OrderClosed {}

const type = 'https://example.com/problems/order-closed';

function problemsOf(...rules: readonly ProblemRule[]): Problems {
  const problems = new Problems();

  problems.add(rules);

  return problems;
}

test('an error of a domain is answered with its status, its type and its title', () => {
  const problems = problemsOf([OrderError, 404], [OrderClosed, { status: 409, type, title: 'The order is closed' }]);
  const closed = new OrderClosed('Order 7 is closed.');
  const problem = problems.of(closed) as Problem;

  expect((problems.of(new OrderError('No order 7.')) as Problem).document()).toMatchObject({
    type: 'about:blank',
    title: 'Not Found',
    status: 404,
    detail: 'No order 7.',
  });
  expect(problem.document()).toEqual({
    type,
    title: 'The order is closed',
    status: 409,
    detail: 'Order 7 is closed.',
  });
  expect(problem.cause).toBe(closed);
});

test('a class answers for those that extend it, the nearest first', () => {
  const problems = problemsOf([OrderError, 404], [OrderClosed, 409]);

  expect(problems.of(new OrderPaid('Paid.'))).toMatchObject({ status: 409 });
});

test('any other error, or what is not one, stays as it is', () => {
  const problems = problemsOf([OrderClosed, 409]);
  const error = new OrderError('No.');

  expect([problems.of(error), problems.of('text')]).toEqual([error, 'text']);
});

test('an error that is declared twice is refused', () => {
  expect(() => problemsOf([OrderClosed, 409], [OrderError, 404], [OrderClosed, 410])).toThrow(
    'OrderClosed is declared twice',
  );
});

test.each([200, 399, 500, 404.5])('the status %d is no refusal', (status) => {
  expect(() => problemsOf([OrderClosed, status])).toThrow('OrderClosed is answered with a status from 400 to 499');
});
