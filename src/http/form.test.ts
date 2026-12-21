import { expect, test } from 'bun:test';

import { array, file, form, integer, string } from '../schema/index.ts';
import { readForm } from './form.ts';

const schema = form({ title: string(), rank: integer(), photo: file(), more: array(file()) }, 2000);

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

test('a form gives its texts and its files, and a field left alone is missing', async () => {
  const photo = new File(['abc'], 'photo.png', { type: 'image/png' });
  const sent = filled(['title', 'é'], ['rank', '2'], ['photo', new File([], '')], ['more', photo], ['more', photo]);
  const fields = (await readForm(post(sent), schema)) as { more: readonly File[] };

  expect(fields).toMatchObject({ title: 'é', rank: 2 });
  expect(fields).not.toHaveProperty('photo');
  expect(fields.more.map(({ name, type, size }) => [name, type, size])).toEqual([
    ['photo.png', 'image/png', 3],
    ['photo.png', 'image/png', 3],
  ]);
});

test.each([
  ['a JSON body', '{}', 'application/json', 415],
  ['a form without its boundary', 'a', 'multipart/form-data', 400],
  ['a form cut short', '--b\r\nContent-Disposition: form-data; name="a"', 'multipart/form-data; boundary=b', 400],
  ['a form too large', 'a'.repeat(2001), 'multipart/form-data; boundary=b', 413],
])('%s is refused', async (_case, body, type, status) => {
  await expect(readForm(post(body, type), schema)).rejects.toMatchObject({ status });
});
