import { createHash } from 'node:crypto';
import { expect, test } from 'bun:test';

import type { Route } from '../routing/index.ts';
import { object, string } from '../schema/index.ts';
import { docsPage } from './page.ts';

const Name = object({ name: string() });
const session = { authenticate: String };
const create: Route = {
  method: 'POST',
  path: '/v1/users',
  contract: { summary: 'Create <a> user', body: Name, returns: Name, session },
  handle: String,
};

function show(...routes: readonly Route[]): Response {
  return docsPage({ title: 'Shop & co', version: '1.0.0' }, routes);
}

test('the page shows each route, escaped', async () => {
  const page = await show(create, { ...create, method: 'DELETE', path: '/v1/cart', contract: {} }).text();

  expect(page).toContain('<h1>Shop &amp; co</h1>');
  expect(page).toContain('Create &lt;a&gt; user');
  expect(page).toContain('Answers 201, with a session.');
  expect(page).toContain('Answers 204.');
  expect(page.match(/<summary>\w+/g)).toEqual(['<summary>Body', '<summary>Data']);
});

test('the policy allows the style of the page and nothing else', async () => {
  const response = show();
  const style = String(/<style>(.*)<\/style>/s.exec(await response.text())?.[1]);
  const hash = createHash('sha256').update(style).digest('base64');

  expect(response.headers.get('Content-Security-Policy')).toBe(`default-src 'none'; style-src 'sha256-${hash}'`);
  expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
});
