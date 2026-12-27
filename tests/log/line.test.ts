import { expect, test } from 'bun:test';

import type { ErrorRecord } from '../../src/log/failure.ts';
import { type LogEvent, type LoggedRequest, logLine, type Origin } from '../../src/log/line.ts';
import invalid from './contract/invalid.json' with { type: 'json' };
import valid from './contract/valid.json' with { type: 'json' };
import { type Line, readLine } from './lines.ts';

// The examples are those of docs/architecture/log-format in orbelhq/.github.
const examples = Object.entries(valid) as readonly (readonly [string, Line])[];
const service = { name: 'Shop API', environment: 'production', version: '1.4.0', root: '/app' };
const time = new Date('2026-12-25T09:30:00.120Z');

/** The line of an event, once it is checked against the schema. */
function lineOf(event: LogEvent): Line {
  return readLine(logLine(service, event));
}

function requestOf({ request_id: id, trace_id: trace, method, route, status, milliseconds }: Line): LoggedRequest {
  const answer = status === null || milliseconds === null ? {} : { answer: { status, milliseconds } };

  return { id: String(id), trace, method: String(method), route: String(route), ...answer };
}

/** The error that a line tells, as Node.js gives it. */
function errorOf({ type, code, places, cause }: ErrorRecord): Error {
  const error = new Error('No card for ada@example.com', cause === null ? {} : { cause: errorOf(cause) });
  const frames = places.map((place) => `    at pay (/app/${place.replace('/acme/', '/@acme/')})`);

  return Object.assign(error, { name: type, code, stack: [`Error: ${error.message}`, ...frames].join('\n') });
}

/** The event that a line tells. */
function eventOf(line: Line): LogEvent {
  const level = line.level as 'info' | 'warning';

  return {
    time: new Date(line.time),
    message: line.message,
    ...(line.request_id !== null && { request: requestOf(line) }),
    ...(line.error !== null && { error: errorOf(line.error) }),
    ...(line.fields !== null && { fields: line.fields }),
    ...(line.origin === null ? { level } : { level: 'error', origin: line.origin as Origin }),
  };
}

test.each(examples)('the example %s of the contract is written', (_name, example) => {
  // The places of PHP have no column, which those of JavaScript always have.
  const isOfPhp = JSON.stringify(example.error).includes('.php');
  const line = lineOf(eventOf(example));

  expect(line).toEqual(isOfPhp ? { ...example, error: line.error } : example);
  expect(line.error?.type).toBe(example.error?.type);
});

const leftOut: readonly (readonly [string, Partial<Line>])[] = [
  ['email_in_the_message', { message: 'message left out: it held a value' }],
  ['email_in_the_fields', { fields: null }],
  ['place_with_its_at_sign', { error: valid.place_without_its_at_sign.error }],
];

test.each(leftOut)('the example %s of the contract is written without its value', (name, expected) => {
  const { line } = invalid[name as 'email_in_the_message'];

  expect(lineOf(eventOf(line))).toMatchObject(expected);
});

const messages: readonly (readonly [string, string, string])[] = [
  ['on one line', 'order\ncreated', 'order created'],
  ['of 500 characters at most', 'a'.repeat(600), 'a'.repeat(500)],
  ['that says something', '', 'no message'],
];

test.each(messages)('a message is a sentence %s', (_case, message, expected) => {
  expect(lineOf({ time, level: 'info', message }).message).toBe(expected);
});

test('the fields hold what a database refused with, and those of the event win', () => {
  const error = Object.assign(new Error('duplicate'), { code: '23505', table: 'users', constraint: 'users_email_key' });
  const line = lineOf({ time, level: 'error', origin: 'unknown', message: 'no', error, fields: { table: 'orders' } });

  expect(line.error?.code).toBe('23505');
  expect(line.fields).toEqual({ table: 'orders', constraint: 'users_email_key' });
});
