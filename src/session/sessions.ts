import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { z } from 'zod';

import type { SessionStore } from '../cache/index.ts';
import { Problem } from '../problem/index.ts';
import type { Authenticator } from '../routing/index.ts';
import { check } from '../validation/index.ts';
import { cookieOf, credentialOf } from './credential.ts';
import { Session } from './session.ts';

/** Where the sessions of an API are kept, for how long, and how a client sends them. */
export interface SessionSettings {
  readonly store: SessionStore;
  /** Seconds a session lasts. */
  readonly lifetime: number;
  /** Whether a browser may send its token in the session cookie. */
  readonly acceptsCookie: boolean;
}

const day = 24 * 60 * 60;
// The longest life of a session, that of a cookie in a browser.
const longest = 400 * day;
// A mark outlives every session that it ended, with a day for the clocks of the servers and the requests in flight. It
// does not follow the lifetime, which a deployment may lower.
const markLifetime = longest + day;

/** What the store keeps of a session. */
interface Stored<T> {
  readonly account: string;
  /** The mark of the account when the session started: `endAll` gives the account another one. */
  readonly mark: string | null;
  readonly values: T;
}

function keyOf(kind: 'session' | 'account', text: string): string {
  return `${kind}.${createHash('sha256').update(text).digest('hex')}`;
}

function newToken(): string {
  return randomBytes(32).toString('base64url');
}

const wrongToken = 'The token is invalid or expired.';

// RFC 6750 §3: a request without a token learns the scheme only, one with a wrong token why it is refused.
function unauthorized(token: string): Problem {
  const [detail, challenge] =
    token === ''
      ? ['A bearer token is required.', 'Bearer']
      : [wrongToken, `Bearer error="invalid_token", error_description="${wrongToken}"`];

  return new Problem(401, detail, { headers: { 'WWW-Authenticate': challenge } });
}

function isSame(expected: string, given: string): boolean {
  const [one, other] = [Buffer.from(expected), Buffer.from(given)];

  return one.byteLength === other.byteLength && timingSafeEqual(one, other);
}

// A browser sends the cookie by itself, even for the page of another site: only a page of the client knows the token.
function checkCsrf({ method, headers }: Request, { csrfToken }: Session<unknown>): void {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !isSame(csrfToken, String(headers.get('X-CSRF-Token')))) {
    throw new Problem(403, 'The X-CSRF-Token header is missing or does not match the session.');
  }
}

/**
 * The sessions of an API: `app.sessions(Account)`, with the schema of what a session holds. Only the hash of each
 * token is stored, so a copy of the store opens no session. A route asks for one with
 * `.requireSession(sessions)`.
 */
export class Sessions<T> implements Authenticator<Session<T>> {
  readonly #schema: z.ZodType<T>;
  readonly #stored: z.ZodType<Stored<T>>;
  readonly #settings: SessionSettings;

  constructor(schema: z.ZodType<T>, settings: SessionSettings) {
    this.#schema = schema;
    this.#stored = z.object({ account: z.string(), mark: z.string().nullable(), values: schema });
    this.#settings = { ...settings, lifetime: Math.min(settings.lifetime, longest) };
  }

  /**
   * Starts a session of an account, that names the user for ever, such as an id: `sessions.start('7', { name })`. Give
   * its token to the client, or its cookie to a browser.
   */
  async start(account: string, values: T): Promise<Session<T>> {
    return this.#open({ account, mark: await this.#markOf(account), values: this.#schema.parse(values) });
  }

  async #open(stored: Stored<T>): Promise<Session<T>> {
    const session = new Session(newToken(), stored.account, stored.values);

    await this.#settings.store.set(keyOf('session', session.token), stored, this.#settings.lifetime);

    return session;
  }

  /** The session of a token, `undefined` when it is wrong or expired, or `endAll` ended it. */
  async find(token: string): Promise<Session<T> | undefined> {
    const stored = await this.#read(token);

    return stored && new Session(token, stored.account, stored.values);
  }

  async #read(token: string): Promise<Stored<T> | undefined> {
    // An older version of the API may have stored other values.
    const { success, data: stored } = check(this.#stored, await this.#settings.store.get(keyOf('session', token)));

    return success && (await this.#isCurrent(stored)) ? stored : undefined;
  }

  // The mark of an account outlives the sessions that it ended: an account without one has ended none that could go on.
  async #isCurrent({ account, mark }: Stored<T>): Promise<boolean> {
    const current = await this.#markOf(account);

    return current === null || current === mark;
  }

  async #markOf(account: string): Promise<string | null> {
    const mark = await this.#settings.store.get(keyOf('account', account));

    return typeof mark === 'string' ? mark : null;
  }

  /**
   * Ends every session of an account, for example when its password changes: then `start` a new one for the client that
   * changed it.
   */
  async endAll(account: string): Promise<void> {
    await this.#settings.store.set(keyOf('account', account), newToken(), markLifetime);
  }

  /**
   * Gives a session a new token, with the same values: do it when its rights change. The old token stops working, and
   * the other sessions of the account go on. Throws a `401` when the session has ended meanwhile, so that a token gives
   * one other at most. On an error, the old session goes on alone.
   */
  async rotate(session: Session<T>): Promise<Session<T>> {
    const stored = await this.#read(session.token);

    if (stored === undefined) {
      throw unauthorized(session.token);
    }

    const rotated = await this.#open(stored);

    try {
      await this.#close(session);
    } catch (error) {
      await this.end(rotated);
      throw error;
    }

    return rotated;
  }

  async #close({ token }: Session<T>): Promise<void> {
    const wasOpen = await this.#settings.store.delete(keyOf('session', token));

    if (!wasOpen) {
      throw unauthorized(token);
    }
  }

  /** Ends a session: its token stops working. One that has already ended is no error. */
  async end({ token }: Session<T>): Promise<void> {
    await this.#settings.store.delete(keyOf('session', token));
  }

  /** The `Set-Cookie` header that gives the session to a browser, for an API with `SESSION_COOKIE=true`. */
  cookie({ token }: Session<T>): string {
    return cookieOf(token, this.#settings.lifetime);
  }

  /** The `Set-Cookie` header that removes the session from a browser, when it signs out. */
  expiredCookie(): string {
    return cookieOf('', 0);
  }

  /**
   * The session of a request. Throws a `401` without a valid token, and a `403` for the cookie without its
   * `X-CSRF-Token` on a request that changes something.
   */
  async authenticate(request: Request): Promise<Session<T>> {
    const { token, byCookie } = credentialOf(request.headers, this.#settings.acceptsCookie);
    const session = await this.find(token);

    if (session === undefined) {
      throw unauthorized(token);
    }

    if (byCookie) {
      checkCsrf(request, session);
    }

    return session;
  }
}
