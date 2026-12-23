import { expect, test } from 'bun:test';
import { z } from 'zod';

import { Page } from '../../src/store/index.ts';
import { jsonSchemaOf } from '../../src/validation/index.ts';
import { outputSchema, pageOf, PageQuery, versioned } from '../../src/routing/output.ts';

const User = z.object({ id: z.int() });

test('a page shows and describes its rows', () => {
  const row = { id: 1, password: 'secret' };
  const page = new Page([row], { page: 1, per_page: 20, total: 1, last_page: 1 });

  expect(pageOf(User).parse(page)).toEqual([{ id: 1 }]);
  expect(outputSchema(pageOf(User))).toEqual({ type: 'array', items: outputSchema(User) });
});

test('a schema that changes a value is described by what it gives', () => {
  const Price = z.object({ cents: z.int().default(0) });

  expect([outputSchema(Price)['required'], jsonSchemaOf(Price, 'input')['required']]).toEqual([['cents'], undefined]);
});

test('a page asked without a query is the first one', () => {
  expect(PageQuery.parse({})).toEqual({ page: 1, per_page: 20 });
});

test('a versioned value shows its schema, and knows its version', () => {
  const Order = versioned(User, (order: { readonly id: number; readonly version: number }) => order.version);
  const order = { id: 1, version: 2 };

  expect(Order.parse(order)).toEqual({ id: 1 });
  expect([Order.versionOf(order), outputSchema(Order as never)]).toEqual([2, outputSchema(User)]);
});
