import { afterEach, beforeEach, expect, test } from 'bun:test';

import { testRun } from '../../src/console/test-run.ts';
import { projectWith } from './sources.ts';

const { DATABASE_URL } = process.env;

beforeEach(() => {
  delete process.env['DATABASE_URL'];
});

afterEach(() => {
  delete process.env['DATABASE_URL'];
  Object.assign(process.env, DATABASE_URL === undefined ? {} : { DATABASE_URL });
});

function isInTurn(settings: string): boolean {
  return testRun(projectWith({ '.env.test': settings })).includes('--test-concurrency=1');
}

test('the files run together with SQLite, where each test has its database', () => {
  expect(isInTurn('DATABASE_URL=sqlite::memory:')).toBe(false);
  expect(isInTurn('PORT=0')).toBe(false);
});

test('the files run in turn on a server, whose database they share', () => {
  expect(isInTurn('# The server.\nDATABASE_URL="postgres://localhost/shop"')).toBe(true);
  expect(isInTurn('DATABASE_URL=mysql://localhost/shop')).toBe(true);
});

test('the environment names the database before the file, as for Node.js', () => {
  process.env['DATABASE_URL'] = 'postgres://localhost/shop';
  expect(isInTurn('DATABASE_URL=sqlite::memory:')).toBe(true);
  process.env['DATABASE_URL'] = 'sqlite::memory:';
  expect(isInTurn('DATABASE_URL=postgres://localhost/shop')).toBe(false);
});

test('without its settings, the project gives the words that make Node.js name the missing file', () => {
  expect(testRun(projectWith())).toContain('--env-file=.env.test');
});
