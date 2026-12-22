import { expect, test } from 'bun:test';

import { routesFiles } from '../../src/console/routes.ts';

test('the routes of a resource are a file of their version, with their test', () => {
  expect(Object.keys(routesFiles)).toEqual(['routes/v{{version}}/{{path}}.ts', 'tests/feature/{{path}}.test.ts']);
  expect(routesFiles['routes/v{{version}}/{{path}}.ts']).toContain(
    'export function {{variable}}Routes(router: Router, app: App): void {',
  );
});
