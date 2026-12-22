import { expect, test } from 'bun:test';

import * as facade from '../../src/mcp/index.ts';

test('the module mcp exports these names and no other', () => {
  expect(Object.keys(facade).sort()).toEqual(['McpServer', 'RouteTools', 'jsonResult', 'versions']);
});
