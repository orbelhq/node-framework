import { expect, test } from 'bun:test';

import type { JsonSchema } from '../../src/validation/index.ts';
import { parseDocument, type Refused, type Resource, resourcesOf } from '../../src/console/document.ts';

const product = { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' } } };

/** What a document gives for one path, whose POST has this body. */
function readWith(path: string, schema: JsonSchema, components: JsonSchema = {}): readonly (Resource | Refused)[] {
  const post = { requestBody: { content: { 'application/json': { schema } } } };

  return resourcesOf(parseDocument(JSON.stringify({ paths: { [path]: { post } }, components })));
}

test.each([
  ['/v1/products', 'Product', 1],
  ['/v2/order-lines', 'OrderLine', 2],
  ['/v1/categories', 'Category', 1],
  ['/v1/boxes', 'Box', 1],
])('a POST %s makes the model %s in the version %i', (path, model, version) => {
  expect(readWith(path, product)).toMatchObject([{ names: { model }, version }]);
});

test('the id is given by the API, so it is no field', () => {
  expect(readWith('/v1/products', product)).toMatchObject([{ fields: [{ name: 'name' }] }]);
});

test('a reference is read where it leads, in a list too', () => {
  const list = { anyOf: [{ $ref: '#/components/a~1b' }, { type: 'null' }] };
  const [read] = readWith('/v1/products', { properties: { on: list } }, { 'a/b': { type: 'boolean' } });

  expect(read).toMatchObject({ fields: [{ input: 'z.boolean().nullable().exactOptional()' }] });
});

test.each([
  ['a reference that leads nowhere', { $ref: '#/components/none' }, '#/components/none is not in the document'],
  ['a reference to itself', { $ref: '#/components/loop' }, 'or refers to itself'],
  ['a body without fields', { type: 'object' }, 'the body of its POST has no field'],
])('%s is refused with its reason', (_case, schema, reason) => {
  const components = { loop: { properties: { child: { $ref: '#/components/loop' } } } };

  expect(readWith('/v1/products', schema, components)).toEqual([
    { path: '/v1/products', reason: expect.stringContaining(reason) as string },
  ]);
});

test.each([
  ['/v1/login', 'is not the plural of a model'],
  ['/v1/items', 'or too vague'],
])('the path %s makes no model', (path, reason) => {
  expect(readWith(path, product)).toEqual([{ path, reason: expect.stringContaining(reason) as string }]);
});

test('a POST without a JSON body is refused', () => {
  expect(resourcesOf({ paths: { '/v1/products': { post: {} } } })).toEqual([
    { path: '/v1/products', reason: 'its POST has no JSON body' },
  ]);
});

test('the other paths and methods make nothing', () => {
  expect(resourcesOf({ paths: { '/v1/products': {}, '/v1/users/{id}/posts': { post: {} } } })).toEqual([]);
});

test('a text that is no OpenAPI document is refused', () => {
  expect(() => parseDocument('[]')).toThrow('This is not an OpenAPI document: it has no paths.');
  expect(() => parseDocument('null')).toThrow('This is not an OpenAPI document');
});
