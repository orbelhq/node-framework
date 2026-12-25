import { expect, test } from 'bun:test';
import { z } from 'zod';

import { declaredJob, job } from '../../src/jobs/job.ts';
import { payloadText } from '../../src/jobs/payload.ts';

const Receipt = z.object({ email: z.email(), copies: z.int().default(1), notes: z.record(z.string(), z.int()) });
const receipts = declaredJob(job('orders.send_receipt', Receipt, () => undefined));

async function refusalOf(payload: unknown): Promise<string> {
  return payloadText(receipts, payload).catch(String);
}

test('a payload is kept in JSON, as it was given', async () => {
  const payload = { email: 'ada@example.com', notes: {} };

  expect(await payloadText(receipts, payload)).toBe('{"email":"ada@example.com","notes":{}}');
});

test('a payload that does not follow its schema is refused, with its fields and none of its values', async () => {
  const refusal = await refusalOf({ email: 'secret', copies: 1.5, notes: { hidden: 'secret' } });

  expect(refusal).toStartWith('TypeError: The payload of orders.send_receipt does not follow its schema: email (');
  expect(refusal).toContain('copies (invalid_type)');
  expect(refusal).toContain('notes (invalid_type)');
  expect(refusal).not.toMatch(/secret|hidden/);
});

test('a name that the schema does not declare is a value of the payload: the refusal leaves it out', async () => {
  const strict = declaredJob(job('orders.send', z.strictObject({ number: z.int() }), () => undefined));
  const refusal = await payloadText(strict, { number: 1, 'ada@example.com': 1 }).catch(String);

  expect(refusal).toBe('TypeError: The payload of orders.send does not follow its schema: unrecognized_keys.');
});

test('a payload is checked as JSON gives it back', async () => {
  const at = z.iso.datetime();
  const dated = declaredJob(job('orders.send', z.object({ at }), () => undefined));
  const day = new Date('2026-12-25T10:00:00Z');

  expect(await payloadText(dated, { at: day })).toBe('{"at":"2026-12-25T10:00:00.000Z"}');
});

test('a rule of the schema may wait', async () => {
  const number = z.int().refine((value) => Promise.resolve(value > 9));
  const waiting = declaredJob(job('orders.send', z.object({ number }), () => undefined));

  await expect(payloadText(waiting, { number: 1 })).rejects.toThrow('number (custom)');
});

test('a payload has 65535 bytes at most, in UTF-8', async () => {
  const texts = declaredJob(job('orders.send', z.object({ a: z.string() }), () => undefined));
  const around = '{"a":""}'.length;
  const largest = { a: 'a'.repeat(65_535 - around) };

  expect(await payloadText(texts, largest)).toHaveLength(65_535);
  await expect(payloadText(texts, { a: `${largest.a}a` })).rejects.toThrow('more than 65535 bytes');
  await expect(payloadText(texts, { a: 'é'.repeat(33_000) })).rejects.toThrow('more than 65535 bytes');
});
