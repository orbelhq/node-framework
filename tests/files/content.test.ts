import { expect, test } from 'bun:test';

import { signatureOf, withTrueType } from '../../src/files/content.ts';

const png = '\x89PNG\r\n\x1a\n';

function fileOf(content: string, type: string): File {
  return new File([Buffer.from(content, 'latin1')], 'photo.png', { type });
}

test.each([
  ['\xff\xd8\xff\xe0', 'image/jpeg'],
  [png, 'image/png'],
  ['GIF89a', 'image/gif'],
  ['RIFF\x00\n\x00\x00WEBPVP8 ', 'image/webp'],
  ['%PDF-1.7', 'application/pdf'],
])('the content %j is %s', async (content, type) => {
  expect(await signatureOf(fileOf(content, ''))).toMatchObject({ type });
});

test.each(['', 'hello', 'RIFF\x00\x00\x00\x00WAVE', ` ${png}`])('the content %j tells nothing', async (content) => {
  expect(await signatureOf(fileOf(content, 'image/png'))).toBeUndefined();
});

test.each([
  ['an image takes the type of its content', png, 'text/plain', 'image/png'],
  ['a page is no image', '<html>', 'image/png', 'application/octet-stream'],
  ['another type stays as the client said', 'a,b', 'text/csv', 'text/csv'],
])('%s', async (_case, content, given, type) => {
  const file = await withTrueType(fileOf(content, given));

  expect([file.name, file.type, file.size]).toEqual(['photo.png', type, content.length]);
});
