import { createHmac } from 'node:crypto';

/** A signed-in client: what its session holds, and the token that opens it. */
export class Session<T> {
  // Private: a session written in a log does not give its token away.
  readonly #token: string;
  /** What names the user for ever, such as an id: `sessions.endAll(session.account)` ends all of theirs. */
  readonly account: string;
  readonly values: T;

  constructor(token: string, account: string, values: T) {
    this.#token = token;
    this.account = account;
    this.values = values;
  }

  /** The token to give to the client, that sends it as `Authorization: Bearer <token>`. */
  get token(): string {
    return this.#token;
  }

  /** What a browser sends in `X-CSRF-Token` with the session cookie, on every request that changes something. */
  get csrfToken(): string {
    return createHmac('sha256', this.#token).update('csrf').digest('hex');
  }
}
