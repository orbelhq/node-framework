import { expect, test } from 'bun:test';

import { Page, pageMeta } from '../../src/store/page.ts';

test.each([
  [0, 1],
  [20, 1],
  [21, 2],
])('%d rows make %d pages', (total, last) => {
  expect(pageMeta({ number: 1, size: 20 }, total)).toEqual({ page: 1, per_page: 20, total, last_page: last });
});

test('a converted page keeps its position', () => {
  const meta = pageMeta({ number: 2, size: 2 }, 5);

  expect(new Page([1, 2], meta).map((rank) => `#${String(rank)}`)).toEqual(new Page(['#1', '#2'], meta));
});
