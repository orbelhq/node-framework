import { expect, test } from 'bun:test';
import { z } from 'zod';

import { FieldsReader, objectSchemaOf } from '../../src/validation/index.ts';
import { readForm } from '../../src/http/form.ts';

const fields = new FieldsReader(
  objectSchemaOf(z.object({ title: z.string(), rank: z.int(), photo: z.file(), more: z.array(z.file()) })),
);

function post(body: FormData | string, type?: string): Request {
  return new Request('http://localhost/', { method: 'POST', body, ...(type && { headers: { 'Content-Type': type } }) });
}

function filled(...entries: readonly (readonly [string, string | File])[]): FormData {
  const sent = new FormData();

  entries.forEach(([name, value]) => {
    sent.append(name, value);
  });

  return sent;
}

test('a form gives its texts and its files with their true type, and a field left alone is missing', async () => {
  const photo = new File(['%PDF-1.7'], 'photo.png', { type: 'image/png' });
  const sent = filled(['title', 'é'], ['rank', '2'], ['photo', new File([], '')], ['more', photo], ['more', photo]);
  const read = (await readForm(post(sent), fields)) as { more: readonly File[] };

  expect(read).toMatchObject({ title: 'é', rank: 2 });
  expect(read).not.toHaveProperty('photo');
  expect(read.more.map(({ name, type, size }) => [name, type, size])).toEqual([
    ['photo.png', 'application/pdf', 8],
    ['photo.png', 'application/pdf', 8],
  ]);
});

test.each([
  ['a JSON body', post('{}', 'application/json'), 415],
  ['a form without its boundary', post('a', 'multipart/form-data'), 400],
  ['a form cut short', post('--b\r\nContent-Disposition: form-data; name="a"', 'multipart/form-data; boundary=b'), 400],
  ['a form too large', post('a'.repeat((10 << 20) + 1), 'multipart/form-data; boundary=b'), 413],
])('%s is refused', async (_case, request, status) => {
  await expect(readForm(request, fields)).rejects.toMatchObject({ status });
});
