import { expect, test } from 'bun:test';

import { Files } from '../../src/eslint/roles.ts';
import { type Place, Uses } from '../../src/eslint/uses.ts';
import { ReadProject } from './typed.ts';

const code = `import type { App } from '@orbel/framework';
import type { Orders } from './domain/order.ts';
import { SqlOrders } from './infrastructure/sql-orders.ts';
import { late } from '../users/late.ts';
export const handle = (app: App) => app.database;
export const query = (app: App) => app.database.queries.selectFrom('orders').selectAll();
export const adapter = (app: App) => new SqlOrders(app.database).find();
export const port = (orders: Orders) => orders.find();
export const other = (app: App) => late(app.database);`;
const path = 'src/orders/order.ts';
const project = new ReadProject({
  [path]: code,
  'src/users/late.ts': `import type { Database } from '@orbel/framework/database';
export const late = (database: Database) => database.queries;`,
  'src/orders/domain/order.ts': 'export interface Orders { find(): Promise<number> }',
  'src/orders/infrastructure/sql-orders.ts': `import type { Database } from '@orbel/framework/database';
export class SqlOrders {
  readonly #database: Database;
  constructor(database: Database) { this.#database = database; }
  find() { return this.#database.transaction(() => Promise.resolve(1)); }
}`,
});

test.each<[Place, readonly string[]]>([
  ['interfaces', ['handle', 'query', 'adapter', 'port', 'other']],
  ['rules', ['handle', 'query', 'adapter', 'other']],
  ['entry', ['query', 'adapter', 'port', 'other']],
  ['beside', ['query', 'other']],
  ['service', ['handle', 'query', 'other']],
  ['storage', ['other']],
])('the place %s refuses %p', (place, names) => {
  const refused = new Uses(project.checker, new Files(project.root)).in(project.fileAt(path), place);
  const lines = refused.map((node) => node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line);

  expect([...new Set(lines)].sort().map((line) => /const (\w+)/.exec(code.split('\n')[line] ?? '')?.[1])).toEqual([
    ...names,
  ]);
});

test('an expression counts once, by what it starts from', () => {
  const refused = new Uses(project.checker, new Files(project.root)).in(project.fileAt(path), 'beside');

  expect(refused.map((node) => node.getText())).toEqual(['app.database', 'late']);
});
