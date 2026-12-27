import { expect, test } from 'bun:test';

import { type Files, linesOf } from '../typed.ts';
import { model, service } from '../users.ts';

const domain = `export interface Order { readonly id: number; total(): number }
export interface Orders { readonly find: (id: number) => Promise<Order> }
export type FindOrder = (id: number) => Promise<Order>;
export interface Clock { now(): Date }
export abstract class Mailer { abstract send(text: string): Promise<void>; }`;
const adapters = `import type { Database } from '@orbel/framework/database';
import type { Clock, Order, Orders } from '../domain/order.ts';
export class SqlOrders implements Orders {
  readonly #database: Database;
  constructor(database: Database) { this.#database = database; }
  static of(database: Database): SqlOrders { return new SqlOrders(database); }
  static all(database: Database): unknown { return database.queries; }
  readonly find = async (id: number): Promise<Order> => {
    await this.#database.transaction(() => Promise.resolve());
    return { id, total: () => 1 };
  };
}
export class SystemClock implements Clock { now(): Date { return new Date(); } }
export const sqlOrders = (database: Database): Orders => new SqlOrders(database);
export const openOrders = (database: Database): Promise<Orders> => Promise.resolve(new SqlOrders(database));
export const listOrders = (database: Database): unknown => database.queries;`;
const useCase = `import type { Order, Orders } from '../domain/order.ts';
export class ShowOrder {
  readonly #orders: Orders;
  constructor(orders: Orders) { this.#orders = orders; }
  run(id: number): Promise<Order> { return this.#orders.find(id); }
}`;
const routes = `import type { Order } from '../domain/order.ts';
export interface UseCases { readonly show: { readonly run: (id: number) => Promise<Order> } }
export function ordersRoutes({ show }: UseCases): unknown { return show.run(1); }
export const reading = (reader: { find: (id: number) => Promise<unknown> }): unknown => reader.find(1);`;

/** The domain `orders`, in layers, with the files of a case over it. */
function orders(files: Files): Files {
  return {
    'src/orders/domain/order.ts': domain,
    'src/orders/infrastructure/sql-orders.ts': adapters,
    'src/orders/application/show-order.ts': useCase,
    'src/orders/interfaces/order.routes.ts': routes,
    ...files,
  };
}

function moduleWith(body: string): Files {
  return orders({
    'src/orders/order.module.ts': `import type { App } from '@orbel/framework';
import { ShowOrder } from './application/show-order.ts';
import type { Orders } from './domain/order.ts';
import { ordersRoutes, reading } from './interfaces/order.routes.ts';
import { listOrders, openOrders, SqlOrders, sqlOrders, SystemClock } from './infrastructure/sql-orders.ts';
const keep = (kept: Orders): ShowOrder => new ShowOrder(kept);
export async function ordersModule(app: App): Promise<unknown> {
${body}
  return [keep, reading, ordersRoutes, SystemClock, await openOrders(app.database), sqlOrders(app.database)];
}
export const names = [ShowOrder, () => listOrders]; // refused`,
  });
}

const refused = {
  'a module that uses the database': moduleWith('const rows = app.database;\nvoid rows.queries; // refused'),
  'a module that calls its adapter': moduleWith(
    'const orders = new SqlOrders(app.database);\nvoid orders.find(1); // refused',
  ),
  'a module that calls the port': moduleWith(
    'const orders = sqlOrders(app.database);\nvoid orders.find(1); // refused',
  ),
  'a module that takes the port apart': moduleWith('const { find } = sqlOrders(app.database); // refused\nvoid find;'),
  'a module that lists rows': moduleWith('void listOrders(app.database); // refused'),
  'a module that lists rows by the class': moduleWith('void SqlOrders.all(app.database); // refused'),
  'a module that gives its adapter to the routes': moduleWith('void reading(new SqlOrders(app.database)); // refused'),
  'a module that gives its adapter as a use case': moduleWith(
    'const orders = new SqlOrders(app.database);\nvoid ordersRoutes({ show: { run: orders.find } }); // refused',
  ),
  'a controller that calls a port': orders({
    'src/orders/interfaces/order.controller.ts': `
import type { FindOrder, Mailer, Order, Orders } from '../domain/order.ts';
export const show = (orders: Orders) => orders.find(1); // refused
export const find = (one: FindOrder) => one(1); // refused
export const mail = (mailer: Mailer) => mailer.send(''); // refused
export const total = (order: Order) => order.total();`,
  }),
  'routes in layers that call a port': orders({
    'src/orders/interfaces/late/routes.ts': `import type { Orders } from '../../domain/order.ts';
export const show = (orders: Orders) => orders.find(1); // refused`,
  }),
  'a use case that gets the application': orders({
    'src/orders/application/late.ts': `import type { App } from '@orbel/framework';
import { SqlOrders } from '../infrastructure/sql-orders.ts';
export const late = (app: App) => app.database; // refused
export const make = SqlOrders.of; // refused`,
  }),
  'a rule of the domain that gets it': orders({
    'src/orders/domain/late.ts': `import type { App } from '@orbel/framework';
export const late = (app: App) => app.database.queries; // refused`,
  }),
  'a file beside the layers': orders({
    'src/orders/order.report.ts': `import type { App } from '@orbel/framework';
export const late = (app: App) => app.database; // refused`,
  }),
  'a service beside the layers': orders({
    'src/orders/order.service.ts': `import type { Database } from '@orbel/framework/database';
import type { Orders } from './domain/order.ts';
import { SqlOrders } from './infrastructure/sql-orders.ts';
export class OrderService {
  readonly #orders: Orders;
  constructor(database: Database) { this.#orders = new SqlOrders(database); void database.queries; // refused
  }
  find(id: number) { return this.#orders.find(id); }
}`,
  }),
};

const accepted = {
  'a module that binds': moduleWith(`const orders = new SqlOrders(app.database);
  void ordersRoutes({ show: new ShowOrder(orders) });
  void [keep(orders), new ShowOrder(await openOrders(app.database))];
  void [SqlOrders.of(app.database), new SystemClock().now()];`),
  'the sessions, the jobs and a check': {
    'bootstrap/app.ts': `import { App, DatabaseCounter, DatabaseSessions, throttle } from '@orbel/framework';
import type { Config } from '@orbel/framework';
import { UserService } from '../src/users/user.service.ts';
const answers = (users: UserService) => async () => { await users.find(1); };
export function createApp(config: Config): App {
  const app = new App(config).sessionStore(new DatabaseSessions(app0(config).database));
  const { cache, database } = app;
  app.checks(answers(new UserService(database)));
  void [cache, throttle({ requests: 1, seconds: 1, counter: new DatabaseCounter(app.database, 'sign-in') })];
  return app;
}
const app0 = (config: Config): App => new App(config);`,
    'src/users/user.service.ts': service,
    'src/users/user.ts': model,
  },
  'the seeds': orders({
    'database/seeds/0001_orders.ts': `import type { Seeder } from '@orbel/framework/data';
export default ({ database }: Seeder) => database.queries;`,
  }),
};

const cases = { ...refused, ...accepted };
const lines = await linesOf(cases);

test.each(Object.keys(cases))('in layers, %s', (name) => {
  expect(lines.refused[name]).toEqual(lines.marked[name]);
});
