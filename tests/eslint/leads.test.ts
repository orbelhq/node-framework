import { expect, test } from 'bun:test';

import { Handover } from '../../src/eslint/handover.ts';
import { Leads } from '../../src/eslint/leads.ts';
import { Files } from '../../src/eslint/roles.ts';
import { Stores } from '../../src/eslint/stores.ts';
import { ReadProject } from './typed.ts';
import { model, service } from './users.ts';

const code = `import type { App } from '@orbel/framework';
import type { Database } from '@orbel/framework/database';
import { UserService } from './user.service.ts';
import { User } from './user.ts';
export const list = (database: Database) => database.queries.selectFrom('users');
export function later(app: App): unknown { return list(app.database); }
export function even(app: App, left: number): unknown { return left === 0 ? later(app) : odd(app, left - 1); }
export function odd(app: App, left: number): unknown { return even(app, left - 1); }
export function ping(left: number): number { return left === 0 ? 0 : pong(left - 1); }
export function pong(left: number): number { return ping(left - 1); }
export class Reads { late(app: App): unknown { return later(app); } }
export const build = (app: App) => new UserService(app.database);
export const names = (rows: User[]) => rows.map((row) => row.name);
export const kinds: readonly (typeof list)[] = [];`;

const path = 'src/users/user.queries.ts';
const project = new ReadProject({ [path]: code, 'src/users/user.service.ts': service, 'src/users/user.ts': model });
const files = new Files(project.root);
const stores = new Stores(project.checker, files);
const handover = new Handover(project.checker, files, stores.givenOf);

test.each([
  ['list', true],
  ['later', true],
  ['even', true],
  ['odd', true],
  ['Reads', true],
  ['ping', false],
  ['pong', false],
  ['build', false],
  ['names', false],
  ['kinds', false],
])('%s leads to the tables: %p', (name, isLead) => {
  const leads = new Leads(project.checker, { files, stores, handover });

  expect(leads.isLead(project.symbolOf(path, name))).toBe(isLead);
});

test('the order of the questions changes no answer', () => {
  const leads = new Leads(project.checker, { files, stores, handover });
  const ask = (name: string) => leads.isLead(project.symbolOf(path, name));

  expect(['pong', 'ping', 'odd', 'even', 'odd', 'pong'].map(ask)).toEqual([false, false, true, true, true, false]);
});

test('a name or a file that the project lacks fails the test that asks for it', () => {
  expect(() => project.symbolOf(path, 'missing')).toThrow('declares no missing');
  expect(() => project.fileAt('src/missing.ts')).toThrow('no src/missing.ts');
});
