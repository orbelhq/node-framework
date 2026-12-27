import { expect, test } from 'bun:test';

import { isSensitive, longestText } from '../../src/log/sensitive.ts';
import schema from './contract/log-line.schema.json' with { type: 'json' };

const refused = [
  'no user for ada@example.com',
  'refused 203.0.113.7',
  'refused 2001:db8::1',
  'called +33 6 12 34 56 78',
  'called 0612345678',
  'GET https://api.example.com/orders',
  'sent Bearer abcdefghijklmnop0123',
  'read eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiI0MiJ9',
  'login with password=hunter2',
];
const accepted = [
  'request served',
  'OrderAlreadyPaid at src/orders/pay.ts:48:5',
  'job 0b8f6a52-6c1e-4f0e-9d53-3f1c2a7be904 failed',
  'invalid token: the session is over',
  '2026-12-25T09:30:00.120Z',
  '0 3 * * *',
  'a @ b.c',
  '@acme/http',
  '',
];

test.each(refused)('%s is sensitive', (text) => {
  expect(isSensitive(text)).toBe(true);
});

test.each(accepted)('"%s" is not sensitive', (text) => {
  expect(isSensitive(text)).toBe(false);
});

// The shapes are written again in the code, one of them otherwise: they must say what the schema says.
test('a text is sensitive when the schema of the contract says so', () => {
  const shapes = schema.$defs.sensitiveText.anyOf.map(({ pattern }) => new RegExp(pattern));
  const parts = ['a', '@', '.', ':', '1', '12 34', ' ', '-', '+', '://', 'eyJ', 'token=', 'Bearer ', 'abcdefgh'];
  const pairs = parts.flatMap((first) => parts.map((second) => first + second));
  const triples = pairs.flatMap((pair) => parts.map((third) => pair + third));
  const texts = [...triples, ...triples.map((text) => text.repeat(4))];
  const differing = texts.filter((text) => isSensitive(text) !== shapes.some((shape) => shape.test(text)));

  expect(texts.length).toBeGreaterThan(5000);
  expect(differing).toEqual([]);
});

test('the longest text is that of the schema', () => {
  expect(longestText).toBe(schema.properties.message.maxLength);
});
