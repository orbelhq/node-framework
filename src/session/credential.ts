// The prefix binds the cookie to this host, over HTTPS and on every path: no subdomain can set it.
const cookieName = '__Host-orbel_session';

/** The token that a request sends, and how. */
export interface Credential {
  /** Empty when the request sends none. */
  readonly token: string;
  readonly byCookie: boolean;
}

function bearerToken(headers: Headers): string {
  return /^Bearer +(\S+)$/i.exec(String(headers.get('Authorization')))?.[1] ?? '';
}

function cookieToken(headers: Headers): string {
  const cookies = String(headers.get('Cookie')).split(/; */);

  return cookies.find((cookie) => cookie.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1) ?? '';
}

/** Whether a request carries the session cookie: what it reads is then private. */
export function hasSessionCookie(headers: Headers): boolean {
  return cookieToken(headers) !== '';
}

/** The Bearer token of a request or else, when the API accepts it, the one of its session cookie. */
export function credentialOf(headers: Headers, acceptsCookie: boolean): Credential {
  const bearer = bearerToken(headers);

  if (bearer !== '') {
    return { token: bearer, byCookie: false };
  }

  return { token: acceptsCookie ? cookieToken(headers) : '', byCookie: acceptsCookie };
}

/** The `Set-Cookie` that gives a token to a browser for a number of seconds; with 0, the browser removes it. */
export function cookieOf(token: string, seconds: number): string {
  return `${cookieName}=${token}; Path=/; Max-Age=${String(seconds)}; HttpOnly; Secure; SameSite=Lax`;
}
