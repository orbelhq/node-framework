import { inspect } from 'node:util';
import { expect, test } from 'bun:test';

import { Session } from '../../src/sessions/session.ts';

test('a session gives its token when asked, and never in a log', () => {
  const session = new Session('secret', { account: 7 });

  expect([session.token, session.values]).toEqual(['secret', { account: 7 }]);
  expect(inspect(session) + JSON.stringify(session)).not.toContain('secret');
});

test('the CSRF token depends on the session, and does not show its token', () => {
  const { csrfToken } = new Session('one', {});

  expect(csrfToken).toMatch(/^[\da-f]{64}$/);
  expect([new Session('one', {}).csrfToken, new Session('two', {}).csrfToken === csrfToken]).toEqual([
    csrfToken,
    false,
  ]);
});
