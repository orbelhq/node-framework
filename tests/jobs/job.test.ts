import { expect, test } from 'bun:test';
import { z } from 'zod';

import { declaredJob, job } from '../../src/jobs/job.ts';

const Receipt = z.object({ number: z.int() });

function declare(name: string): () => unknown {
  return () => declaredJob(job(name, Receipt, () => undefined));
}

test('a job keeps its name, its schema, its function and the fields of its payload', () => {
  const send = (): undefined => undefined;
  const declared = declaredJob(job('orders.send_receipt', Receipt, send));

  expect(declared).toMatchObject({ name: 'orders.send_receipt', fields: { number: { type: 'integer' } } });
  expect([declared.payload, declared.handle]).toEqual([Receipt, send]);
});

test.each(['orders.send', 'shop_orders.send_receipt_2', `a.${'b'.repeat(98)}`])('%s names a job', (name) => {
  expect(declare(name)).not.toThrow();
});

test.each(['', 'orders', 'orders.', 'Orders.send', 'orders.sendReceipt', 'orders.send_', 'orders.send it', 'a.b.c'])(
  '"%s" names no job',
  (name) => {
    expect(declare(name)).toThrow('is no name of a job');
  },
);

test('a name has 100 characters at most', () => {
  expect(declare(`a.${'b'.repeat(99)}`)).toThrow('100 characters at most');
});

test('a payload that JSON cannot describe, or that is no object, is refused at the declaration', () => {
  const dated = job('orders.send', z.object({ day: z.date() }), () => undefined);

  expect(() => declaredJob(dated)).toThrow();
  expect(() => declaredJob({ ...dated, payload: z.string() })).toThrow('must be an object');
});
