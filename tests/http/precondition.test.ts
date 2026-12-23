import { expect, test } from 'bun:test';
import { z } from 'zod';

import { type Method, type Precondition, type Route, versioned } from '../../src/routing/index.ts';
import { entityTag } from '../../src/http/etag.ts';
import { readPrecondition, type SentPrecondition } from '../../src/http/precondition.ts';

const User = z.object({ id: z.int(), name: z.string() });

function read(method: Method, contract: Route['contract'], tag?: string): Precondition | undefined {
  const request = new Request('http://localhost/', {
    method,
    ...(tag !== undefined && { headers: { 'If-Match': tag } }),
  });

  return readPrecondition({ method, path: '/users', contract }, request);
}

test('a write that checks no If-Match refuses it, and a GET ignores it', () => {
  expect(() => read('PUT', {}, '"3"')).toThrow('This route does not check If-Match: send the request without it.');
  expect(() => read('DELETE', {}, '')).toThrow('This route does not check If-Match');
  expect([read('GET', {}, '"3"'), read('PUT', {})]).toEqual([undefined, undefined]);
});

test('a write that checks nothing refuses If-None-Match too, which asks not to write over a resource', () => {
  const request = new Request('http://localhost/', { method: 'PUT', headers: { 'If-None-Match': '*' } });
  const readFor = (contract: Route['contract']) => () =>
    readPrecondition({ method: 'PUT', path: '/users', contract }, request);

  expect(readFor({})).toThrow('This route does not check If-None-Match: send the request without it.');
  expect(readFor({ precondition: 'optional' })()).toBeDefined();
});

test('a route that requires If-Match says so without it', () => {
  const contract = { precondition: 'required' } as const;

  expect(() => read('PUT', contract)).toThrow('Send If-Match with the ETag that a GET of the resource gives.');
  expect(read('PUT', contract, '"3"')).toBeDefined();
  expect(read('PUT', { precondition: 'optional' })).toBeDefined();
});

test('a row is checked as a GET shows it, without what stays private', () => {
  const stored = { id: 1, name: 'Ada', password: 'x' };
  const check = read('PUT', { precondition: 'optional' }, entityTag('{"data":{"id":1,"name":"Ada"}}'))?.on(User);

  expect(() => check?.(stored)).not.toThrow();
  expect(() => check?.({ ...stored, name: 'Changed' })).toThrow('If-Match does not name the current version');
});

test('a row with a version of its own is checked on it', () => {
  const output = versioned(User, ({ id }: z.infer<typeof User>) => id);
  const check = read('PUT', { precondition: 'optional' }, '"7"')?.on(output);

  expect(() => check?.({ id: 7, name: 'Ada' })).not.toThrow();
  expect(() => check?.({ id: 8, name: 'Ada' })).toThrow('If-Match does not name the current version');
});

test.each([
  ['"3"', true],
  ['"2", "3"', true],
  ['"3-gzip"', true],
  ['*', true],
  ['W/"3"', false],
  ['"2"', false],
  ['3', false],
  ['', false],
])('If-Match: %s names the version 3: %p', (tag, isNamed) => {
  const check = (): void => read('PUT', { precondition: 'required' }, tag)?.version(3);
  const accept = expect(check);

  (isNamed ? accept.not : accept).toThrow();
});

test('a handler that compares nothing is a fault once If-Match is sent', () => {
  const contract = { precondition: 'optional' } as const;
  const checkOf = (tag?: string): SentPrecondition => read('PUT', contract, tag) as SentPrecondition;
  const [byVersion, byRow, byItself] = [checkOf('"3"'), checkOf('*'), checkOf('"3"')];

  byVersion.version(3);
  byRow.on(User)({ id: 1, name: 'Ada' });
  expect(byItself.expected(Number)).toBe(3);

  for (const compared of [byVersion, byRow, byItself, checkOf()]) {
    expect(() => {
      compared.checkCompared();
    }).not.toThrow();
  }

  expect(() => {
    checkOf('"3"').checkCompared();
  }).toThrow('its handler never compared If-Match');
});
