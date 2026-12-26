import { expect, test } from 'bun:test';

import { Disguise } from '../../src/eslint/disguise.ts';
import { Files } from '../../src/eslint/roles.ts';
import { Stores } from '../../src/eslint/stores.ts';
import { ReadProject } from './typed.ts';

const pairs: readonly (readonly [string, string, boolean])[] = [
  ['Storage', 'Storage', false],
  ['Storage', 'Storage | undefined', false],
  ['Storage', 'Rows', true],
  ['Storage', 'unknown', true],
  ['Storage', 'object', true],
  ['Storage', 'any', false],
  ['Storage', 'Port', true],
  ['Storage', 'Table<{ id: number }>', true],
  ['SqlOrders', 'Port', false],
  ['SqlOrders', 'SyncPort', false],
  ['SqlOrders', '{ find: unknown }', true],
  ['App', 'App', false],
  ['App', '{ storage: Rows }', true],
  ['App', '{ storage: Storage }', false],
  ['App', '{ cache: unknown }', false],
  ['App', '{ cache: unknown; storage: Rows }', true],
  ['App', 'unknown', true],
  ['{ app: App }', '{ app: { storage: Rows } }', true],
  ['{ a: { b: Storage } }', 'object', true],
  ['{ a: { b: string } }', 'object', false],
  ['Storage[]', 'Rows[]', true],
  ['Storage[]', 'Storage[]', false],
  ['Promise<Storage>', 'Promise<Rows>', true],
  ['() => Storage', '() => Rows', true],
  ['() => Storage', '() => Storage', false],
  ['Map<string, Storage>', 'unknown', true],
  ['Map<string, string>', 'unknown', false],
  ['App', '{ storage: Rows } | undefined', true],
  ['App | undefined', 'App | string', false],
  ['string', 'unknown', false],
];
const declared = pairs.map(([real, shown], index) => {
  const place = String(index);

  return `declare const real${place}: ${real};\ndeclare const shown${place}: ${shown};`;
});
const path = 'src/orders/order.module.ts';
const project = new ReadProject({
  [path]: `import type { App } from '@orbel/framework';
import type { Storage, Table } from '@orbel/framework/data';
import type { Port, SyncPort } from './domain/order.ts';
import type { SqlOrders } from './infrastructure/sql-orders.ts';
interface Rows { readonly queries: unknown }
${declared.join('\n')}`,
  'src/orders/domain/order.ts': `export interface Port { find(): Promise<number> }
export interface SyncPort { find(): unknown }`,
  'src/orders/infrastructure/sql-orders.ts':
    'export class SqlOrders { find(): Promise<number> { return Promise.resolve(1); } }',
});
const files = new Files(project.root);
const disguise = new Disguise(project.checker, files, (type) => new Stores(project.checker, files).of(type));
const typeOf = (name: string) => project.typeOf(path, name);

const cases = pairs.map(([real, shown, isHidden], index) => [`${real} as ${shown}`, String(index), isHidden] as const);

test.each(cases)('%s, the pair %s, hides the storage: %p', (_, place, isHidden) => {
  expect(disguise.hides(typeOf(`real${place}`), typeOf(`shown${place}`))).toBe(isHidden);
});
