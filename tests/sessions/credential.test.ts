import { expect, test } from 'bun:test';

import { cookieOf, credentialOf, hasSessionCookie } from '../../src/sessions/credential.ts';

const byCookie = { Cookie: 'theme=dark; __Host-orbel_session=abc; other=1' };

test('the token is the one of the Bearer scheme', () => {
  const tokens = ['Bearer abc', 'bearer  abc', 'Basic abc', 'abc', 'Bearer', 'Bearer a b'].map(
    (Authorization) => credentialOf(new Headers({ Authorization }), false).token,
  );

  expect(tokens).toEqual(['abc', 'abc', '', '', '', '']);
});

test('the cookie gives the token only to an API that accepts it, and after the Bearer token', () => {
  expect(credentialOf(new Headers(byCookie), true)).toEqual({ token: 'abc', byCookie: true });
  expect(credentialOf(new Headers(byCookie), false)).toEqual({ token: '', byCookie: false });
  expect(credentialOf(new Headers({ ...byCookie, Authorization: 'Bearer xyz' }), true)).toEqual({
    token: 'xyz',
    byCookie: false,
  });
  expect(credentialOf(new Headers(), true).token).toBe('');
});

test('only the cookie of the session is one', () => {
  const sent = [byCookie.Cookie, 'orbel_session=abc', 'x__Host-orbel_session=abc'];

  expect(sent.map((Cookie) => hasSessionCookie(new Headers({ Cookie })))).toEqual([true, false, false]);
  expect(hasSessionCookie(new Headers())).toBe(false);
});

test('no script reads the cookie, and no other site sends it with a form', () => {
  expect(cookieOf('abc', 60)).toBe('__Host-orbel_session=abc; Path=/; Max-Age=60; HttpOnly; Secure; SameSite=Lax');
});
