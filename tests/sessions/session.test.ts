import { inspect } from 'node:util';
import { expect, test } from 'bun:test';

import { Session } from '../../src/sessions/session.ts';

test('a session gives its token when asked, and never in a log', () => {
  const session = new Session('secret', '7', { account: 7 });

  expect([session.token, session.account, session.values]).toEqual(['secret', '7', { account: 7 }]);
  expect(inspect(session) + JSON.stringify(session)).not.toContain('secret');
});

test('the CSRF token depends on the session, and does not show its token', () => {
  const { csrfToken } = new Session('one', '7', {});

  expect(csrfToken).toMatch(/^[\da-f]{64}$/);
  expect([new Session('one', '7', {}).csrfToken, new Session('two', '7', {}).csrfToken === csrfToken]).toEqual([
    csrfToken,
    false,
  ]);
});
