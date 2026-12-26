import { expect, test } from 'bun:test';

import { Files } from '../../src/eslint/roles.ts';
import { type Store, Stores } from '../../src/eslint/stores.ts';
import { ReadProject } from './typed.ts';

const code = `import type { App, Cache } from '@orbel/framework';
import { type Page, Storage, type Table } from '@orbel/framework/data';
import type { Connection, Database, Queries, Source } from '@orbel/framework/database';
import type { DatabaseSync } from 'node:sqlite';
import type { Pool } from 'pg';
import type { FindOrder, Mailer, Order, Orders, Policy } from '../domain/order.ts';
export class SqlOrders {}
declare const app: App;
declare const cache: Cache;
declare const page: Page<Order>;
declare const storage: Storage | undefined;
declare const source: Source;
declare const either: Storage | Table<{ readonly id: number }>;
const databaseReplica = app.database.replica;
const replica = app.storage.replica;
declare const database: Database;
declare const table: Table<{ readonly id: number }>;
declare const connection: Connection;
declare const queries: Queries;
declare const pool: Pool;
declare const file: DatabaseSync;
const row = queries.selectFrom('orders').selectAll().executeTakeFirst().then();
const built = Storage;
const adapter = new SqlOrders();
declare const port: Orders;
declare const ask: FindOrder;
declare const mailer: Mailer;
declare const policy: Policy;
declare const order: Order;`;
const domain = `export interface Order { readonly id: number; total(): number }
export interface Orders { name(): string; readonly find: (id: number) => Promise<Order> }
export type FindOrder = (id: number) => Promise<Order>;
export interface Policy { allows(order: Order): boolean }
export abstract class Mailer { abstract send(): Promise<void>; }`;

const path = 'src/orders/infrastructure/sql-orders.ts';
const project = new ReadProject({ [path]: code, 'src/orders/domain/order.ts': domain });
const stores = new Stores(project.checker, new Files(project.root));
const typeOf = (name: string) => project.typeOf(path, name);

test.each<[string, Store | undefined]>([
  ['storage', 'handle'],
  ['replica', 'handle'],
  ['database', 'handle'],
  ['databaseReplica', 'handle'],
  ['source', 'handle'],
  ['either', 'open'],
  ['table', 'open'],
  ['connection', 'open'],
  ['queries', 'open'],
  ['pool', 'open'],
  ['file', 'open'],
  ['adapter', 'adapter'],
  ['port', 'port'],
  ['ask', 'port'],
  ['mailer', 'port'],
  ['app', undefined],
  ['cache', undefined],
  ['page', undefined],
  ['row', undefined],
  ['built', undefined],
  ['policy', undefined],
  ['order', undefined],
])('%s is %p to the tables', (name, store) => {
  expect(stores.of(typeOf(name))).toBe(store);
});

test('an adapter and a port are no storage by themselves', () => {
  expect(['storage', 'table', 'adapter', 'port'].map((name) => stores.givenOf(typeOf(name)))).toEqual([
    'handle',
    'open',
    undefined,
    undefined,
  ]);
});
