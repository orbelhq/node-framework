import { expect, test } from 'bun:test';

import { originOf } from '../../src/log/origin.ts';
import { BrokenRule } from '../../src/problem/index.ts';

const root = process.cwd();
const core = `run (${root}/src/http/app.ts:1:1)`;
const project = `pay (${root}/app/orders/pay.ts:48:5)`;
const library = `query (${root}/node_modules/pg/lib/client.js:9:9)`;
const system = 'connect (node:net:1:1)';

/** An error whose stack has these places, with other members. */
function failure(frames: readonly string[], facts: object = {}): Error {
  const error = new Error('no');

  error.stack = ['Error: no', ...frames.map((frame) => `    at ${frame}`)].join('\n');

  return Object.assign(error, facts);
}

const wrapped = failure([core], { cause: failure([], { syscall: 'connect' }) });

test.each<readonly [string, unknown, string]>([
  ['code of the project', failure([project, core]), 'product'],
  ['a library that the project calls', failure([library, project, core]), 'product'],
  ['Node.js, below the project', failure([system, project]), 'product'],
  ['the core alone', failure([core]), 'orbel'],
  ['a library that the core calls', failure([library, core]), 'orbel'],
  ['the core, that the project called', failure([core, project]), 'unknown'],
  ['the core, with a code', failure([core], { code: 'ERR_SQLITE_ERROR' }), 'unknown'],
  ['the network', failure([project], { syscall: 'connect', code: 'ECONNREFUSED' }), 'unknown'],
  ['the network, as the cause', wrapped, 'unknown'],
  ['another API, for `fetch`', failure([project], { code: 'UND_ERR_HEADERS_TIMEOUT' }), 'unknown'],
  ['a delay that ended', failure([project], { name: 'TimeoutError' }), 'unknown'],
  ['no place', failure([]), 'unknown'],
  ['code out of the project', failure(['pay (/elsewhere/pay.ts:1:1)']), 'unknown'],
  ['a rule that the project broke', new BrokenRule('A list has no ETag.'), 'product'],
  ['a text that was thrown', 'no', 'unknown'],
])('the origin of %s', (_case, error, origin) => {
  expect(originOf({ error, isCalled: false }, root)).toBe(origin as 'unknown');
});

test('what left code that the core called is never said to be of the core', () => {
  expect(originOf({ error: failure([core]), isCalled: true }, root)).toBe('unknown');
  expect(originOf({ error: failure([project, core]), isCalled: true }, root)).toBe('product');
});
