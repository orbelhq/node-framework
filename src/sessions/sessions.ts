import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import type { z } from 'zod';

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

function keyOf(token: string): string {
  return `session.${createHash('sha256').update(token).digest('hex')}`;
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
  readonly #settings: SessionSettings;

  constructor(schema: z.ZodType<T>, settings: SessionSettings) {
    this.#schema = schema;
    this.#settings = settings;
  }

  /** Starts a session: give its token to the client, or its cookie to a browser. */
  async start(values: T): Promise<Session<T>> {
    const session = new Session(randomBytes(32).toString('base64url'), this.#schema.parse(values));

    await this.#settings.store.set(keyOf(session.token), session.values, this.#settings.lifetime);

    return session;
  }

  /** The session of a token, `undefined` when it is wrong or expired. */
  async find(token: string): Promise<Session<T> | undefined> {
    const stored = await this.#settings.store.get(keyOf(token));
    // An older version of the API may have stored other values.
    const { success, data: values } = check(this.#schema, stored);

    return success ? new Session(token, values) : undefined;
  }

  /**
   * Gives a session a new token, with the same values: do it when its rights change. The old token stops working.
   * Throws a `401` when the session has ended meanwhile, so that a token gives one other at most. On an error, the old
   * session goes on alone.
   */
  async rotate(session: Session<T>): Promise<Session<T>> {
    const rotated = await this.start(session.values);

    try {
      await this.#close(session);
    } catch (error) {
      await this.end(rotated);
      throw error;
    }

    return rotated;
  }

  async #close({ token }: Session<T>): Promise<void> {
    const wasOpen = await this.#settings.store.delete(keyOf(token));

    if (!wasOpen) {
      throw unauthorized(token);
    }
  }

  /** Ends a session: its token stops working. One that has already ended is no error. */
  async end({ token }: Session<T>): Promise<void> {
    await this.#settings.store.delete(keyOf(token));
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
