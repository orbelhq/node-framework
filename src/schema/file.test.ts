import { expect, test } from 'bun:test';

import { file } from './file.ts';

const photo = new File(['abc'], 'photo.png', { type: 'image/PNG; a=b' });

test('a file is accepted within its size and its types', () => {
  expect(file().max(3).types('image/jpeg', 'image/png').check(photo)).toEqual({ value: photo });
});

test.each([
  [file(), 'photo.png', 'must be a file'],
  [file().max(2), photo, 'must be at most 2 bytes'],
  [file().types('image/gif', 'image/jpeg'), photo, 'must be of type image/gif, image/jpeg'],
])('a wrong file is refused', (schema, value, message) => {
  expect(schema.check(value)).toEqual({ issues: [{ path: '', message }] });
});

test('the JSON Schema of a file is a binary text', () => {
  expect(file().types('image/png').max(5).jsonSchema()).toEqual({
    type: 'string',
    format: 'binary',
    contentMediaType: 'image/png',
  });
});
