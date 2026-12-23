import { createHash } from 'node:crypto';
import { expect, test } from 'bun:test';
import { z } from 'zod';

import type { Route } from '../../src/routing/index.ts';
import { docsPage, docsScript } from '../../src/docs/page.ts';

const Name = z.object({ name: z.string() });
const session = { authenticate: String };
const create: Route = {
  method: 'POST',
  path: '/v1/users',
  contract: { summary: 'Create <a> user', body: Name, returns: Name, status: 201, session },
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

test('each route has its link and its form', async () => {
  const page = await show(create).text();

  expect(page).toContain('<a href="#post/v1/users"><b>POST</b> /v1/users</a>');
  expect(page).toContain('<section id="post/v1/users">');
  expect(page).toContain('<form data-method="POST" data-path="/v1/users">');
});

function hashIn(page: string, tag: RegExp): string {
  return createHash('sha256')
    .update(String(tag.exec(page)?.[1]))
    .digest('base64');
}

test('the policy allows the style and the script of the page, and requests to this API only', async () => {
  const response = show();
  const page = await response.text();
  const policy = String(response.headers.get('Content-Security-Policy')).split('; ');

  expect(policy).toContain("default-src 'none'");
  expect(policy).toContain("connect-src 'self'");
  expect(policy).toContain(`style-src 'sha256-${hashIn(page, /<style>(.*)<\/style>/s)}'`);
  expect(policy).toContain(`script-src 'self' 'sha256-${hashIn(page, /<script type="module">(.*)<\/script>/s)}'`);
  expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
});

test('the script is served as it is written', async () => {
  const response = docsScript();

  expect(response.headers.get('Content-Type')).toBe('text/javascript; charset=utf-8');
  expect(await response.text()).toContain('export function listen(');
});
