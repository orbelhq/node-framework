import { expect, test } from 'bun:test';

import { holds, orderOf } from '../../src/store/order.ts';

test('a row holds the values it has, and null for the ones it has not', () => {
  const row = { id: 1, name: 'Ada', active: false };
  const asked = [{}, { name: 'Ada', active: false }, { age: null }, { name: 'ada' }, { active: null }, { id: '1' }];

  expect(asked.map((where) => holds(row, where))).toEqual([true, true, true, false, false, false]);
});

const rows = [{ id: 1, rank: 10 }, { id: 2 }, { id: 3, rank: 9 }, { id: 4, rank: 10 }, { id: 5, rank: null }];

function sortedIds(sort: string): readonly number[] {
  return rows.toSorted(orderOf(sort)).map(({ id }) => id);
}

test('the values are in order, the missing ones first, and equal rows stay in place', () => {
  expect(['rank', '-rank', '-id'].map(sortedIds)).toEqual([
    [2, 5, 3, 1, 4],
    [1, 4, 3, 2, 5],
    [5, 4, 3, 2, 1],
  ]);
});
