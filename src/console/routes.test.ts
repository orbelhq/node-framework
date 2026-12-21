import { expect, test } from 'bun:test';

import { routesFiles } from './routes.ts';

test('the routes of a resource have their own file, with its test', () => {
  expect(Object.keys(routesFiles)).toEqual(['src/routes/{{path}}.ts', 'src/routes/{{path}}.test.ts']);
});
