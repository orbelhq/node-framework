import { expect, test } from 'bun:test';
import { z } from 'zod';

import type { Route } from '../../src/routing/index.ts';
import { requestForm } from '../../src/docs/form.ts';

function formOf(method: Route['method'], contract: Route['contract']): string {
  return requestForm({ method, path: '/v1/photos/{id:int}', contract, handle: String }).text.replace(/\s+/g, ' ');
}

test('a value of the path starts with an example, and one of the query is left to the reader', () => {
  const form = formOf('GET', { query: z.object({ name: z.string().optional(), sort: z.enum(['id', '-id']) }) });

  expect(form).toContain('<form data-method="GET" data-path="/v1/photos/{id}">');
  expect(form).toContain('<input name="path.id" value="1" required />');
  expect(form).toContain('<input name="query.name" value="" placeholder=optional />');
  expect(form).toMatch(/<select name="query.sort"> <option><\/option> ?<option>id<\/option> ?<option>-id<\/option>/);
  expect(form).not.toContain('textarea');
});

test('a JSON body starts with an example, escaped', () => {
  const form = formOf('POST', { body: z.object({ title: z.string().default('<b>') }) });

  expect(form).toContain('{ &quot;title&quot;: &quot;&lt;b&gt;&quot; }</textarea>');
});

test('a body with a file has an input for each field', () => {
  const body = z.object({ title: z.string(), rank: z.int(), photo: z.file(), more: z.array(z.file()) });
  const form = formOf('POST', { body });

  expect(form).toContain('<input name="form.title" value="text" required />');
  expect(form).toContain('<input name="form.rank" value="1" required />');
  expect(form).toContain('<input type="file" name="form.photo" />');
  expect(form).toContain('<input type="file" name="form.more" multiple />');
});
