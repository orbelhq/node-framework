import { expect, test } from 'bun:test';

import { placesOf } from '../../src/log/places.ts';

const root = '/srv/my shop';

/** An error of the message given, whose stack has these places. */
function failure(message: string, ...frames: readonly string[]): Error {
  const error = new Error(message);

  error.stack = [`Error: ${message}`, ...frames.map((frame) => `    at ${frame}`)].join('\n');

  return error;
}

test('the places of a real error start from the root of the project, the nearest first', () => {
  const [nearest] = placesOf(new Error('no'), process.cwd());

  expect(nearest).toMatch(/^tests\/log\/places\.test\.ts:\d+:\d+$/);
});

const frames: readonly (readonly [string, string, readonly string[]])[] = [
  ['a function', 'pay (/srv/my shop/src/pay.ts:48:5)', ['src/pay.ts:48:5']],
  ['a method under another name', 'Pay.run [as go] (/srv/my shop/src/pay.ts:48:5)', ['src/pay.ts:48:5']],
  ['a module, by its address', 'file:///srv/my%20shop/src/pay.ts:48:5', ['src/pay.ts:48:5']],
  ['an address with a wrong escape', 'file:///srv/my%20shop/src/%zz.ts:1:2', ['src/%zz.ts:1:2']],
  ['an asynchronous function', 'async pay (/srv/my shop/src/pay.ts:48:5)', ['src/pay.ts:48:5']],
  ['an asynchronous module', 'async file:///srv/my%20shop/src/pay.ts:48:5', ['src/pay.ts:48:5']],
  ['a folder with parentheses', 'pay (/srv/my shop/src/a (b)/pay.ts:48:5)', ['src/a(b)/pay.ts:48:5']],
  [
    'a package with a scope',
    'get (/srv/my shop/node_modules/@acme/http/a.js:1:2)',
    ['node_modules/acme/http/a.js:1:2'],
  ],
  ['a file out of the project', 'get (/srv/shared/a.js:1:2)', ['../shared/a.js:1:2']],
  ['Node.js itself', 'new URL (node:internal/url:911:25)', ['node:internal/url:911:25']],
  ['a function of the engine', 'Array.map (<anonymous>)', []],
  ['a code that was made from a text', 'eval (eval at run (/srv/my shop/a.js:1:2), <anonymous>:1:1)', []],
  ['a path with the shape of a phone number', 'pay (/srv/my shop/releases/20261227093000/pay.ts:4:5)', []],
];

test.each(frames)('%s', (_case, frame, places) => {
  expect(placesOf(failure('no', frame), root)).toEqual([...places]);
});

test('a message never gives a place, even when it looks like one', () => {
  const message = 'refused:\n    at Ada (/home/ada/notes.ts:1:2)';

  expect(placesOf(failure(message, 'pay (/srv/my shop/src/pay.ts:48:5)'), root)).toEqual(['src/pay.ts:48:5']);
});

test('a message that changed after the error was made hides no place', () => {
  const error = failure('first', 'pay (/srv/my shop/src/pay.ts:48:5)');

  error.message = 'second';

  expect(placesOf(error, root)).toEqual(['src/pay.ts:48:5']);
});

test('an error without a stack has no place, and a deep one has 50', () => {
  const bare = new Error('no');

  delete bare.stack;

  const deep = failure('no', ...Array.from({ length: 60 }, () => 'pay (/srv/my shop/src/pay.ts:48:5)'));

  expect([placesOf(bare, root).length, placesOf(deep, root).length]).toEqual([0, 50]);
});
