import { expect, test } from 'bun:test';

import { namesOf } from './names.ts';

test('a model of two words names its code, its folder, its table and its sentences', () => {
  expect(namesOf('ProductLine')).toEqual({
    model: 'ProductLine',
    models: 'ProductLines',
    variable: 'productLines',
    file: 'product-line',
    path: 'product-lines',
    table: 'product_lines',
    one: 'a product line',
    many: 'product lines',
  });
});

test.each([
  ['Category', 'categories'],
  ['Day', 'days'],
  ['Address', 'addresses'],
  ['Box', 'boxes'],
  ['Branch', 'branches'],
  ['User2', 'user2s'],
])('several %s are %s', (model, path) => {
  expect(namesOf(model).path).toBe(path);
});

test('the article follows the sound of a vowel', () => {
  expect([namesOf('Order').one, namesOf('User').one]).toEqual(['an order', 'a user']);
});

test.each(['', 'product', 'Product-Line', 'product_line', '../Product', 'URL', 'Été', `A${'b'.repeat(32)}`])(
  '%j is refused',
  (model) => {
    const call = (): unknown => namesOf(model);

    expect(call).toThrow('is no name of a model');
  },
);

test.each(['Page', 'Storage', 'Param', 'Service', 'Item', 'OrderItem', 'DataSource'])(
  '%s is taken or vague',
  (model) => {
    const call = (): unknown => namesOf(model);

    expect(call).toThrow('taken by the framework, or too vague');
  },
);
