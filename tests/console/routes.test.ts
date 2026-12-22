import { expect, test } from 'bun:test';

import { routesFiles, routesFunction } from '../../src/console/routes.ts';

test('the routes of a resource are a function of their version, with their test', () => {
  expect(Object.keys(routesFiles)).toEqual(['tests/feature/{{path}}.test.ts']);
  expect(routesFunction).toContain('function {{variable}}Routes(router: Router, app: App): void {');
});
