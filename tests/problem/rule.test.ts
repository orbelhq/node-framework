import { expect, test } from 'bun:test';

import { BrokenRule } from '../../src/problem/rule.ts';

test('a broken rule is an error of the code, by its name', () => {
  const cause = new Error('no');
  const broken = new BrokenRule('A list has no ETag.', { cause });

  expect(broken).toBeInstanceOf(TypeError);
  expect([String(broken), broken.cause]).toEqual(['BrokenRule: A list has no ETag.', cause]);
});
