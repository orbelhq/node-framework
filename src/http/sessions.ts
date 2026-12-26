import type { z } from 'zod';

import type { SessionStore } from '../cache/index.ts';
import type { Config } from '../config/index.ts';
import { Sessions } from '../session/index.ts';

type SessionSettings = Pick<Config, 'sessionLifetime' | 'sessionCookie'>;

/** Opens the sessions of an API, all in one store. */
export class SessionOpener {
  readonly #config: SessionSettings;
  #store: SessionStore;
  #hasOpened = false;

  constructor(config: SessionSettings, store: SessionStore) {
    this.#config = config;
    this.#store = store;
  }

  /** The sessions that hold the values of a schema. */
  open<T>(values: z.ZodType<T>): Sessions<T> {
    const { sessionLifetime: lifetime, sessionCookie: acceptsCookie } = this.#config;

    this.#hasOpened = true;

    return new Sessions(values, { store: this.#store, lifetime, acceptsCookie });
  }

  /** Changes the store. Throws once sessions were opened: they would stay in the one before. */
  keepIn(store: SessionStore): void {
    if (this.#hasOpened) {
      throw new TypeError(
        'The store of the sessions is given after app.sessions(): call app.sessionStore() before it.',
      );
    }

    this.#store = store;
  }
}
