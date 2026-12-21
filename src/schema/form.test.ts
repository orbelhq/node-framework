import { expect, test } from 'bun:test';

import { array } from './array.ts';
import { file } from './file.ts';
import { form, isForm } from './form.ts';
import { integer } from './number.ts';

const photo = new File(['abc'], 'photo.png');

test('a form reads its texts and its files', () => {
  const schema = form({ rank: integer(), photo: file(), more: array(file()) });
  const sent: Readonly<Record<string, readonly (string | File)[]>> = { rank: ['2'], photo: [photo], more: [photo] };
  const values = { rank: 2, photo, more: [photo] };

  expect(schema.check(schema.readFields((name) => sent[name] ?? []))).toEqual({ value: values });
});

test('a partial form is still a form, of the same size', () => {
  const partial = form({ photo: file() }, 5).partial();

  expect(isForm(partial)).toBe(true);
  expect([partial.check({}), partial.largest, form({}).largest]).toEqual([{ value: {} }, 5, 10_485_760]);
});
