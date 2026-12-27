import { resolve } from 'node:path';

import { z } from 'zod';

import type { Config } from '../config/index.ts';
import type { HeaderValues } from '../headers/index.ts';
import { type App, serveDomains } from '../http/index.ts';
import { testConfig } from './config.ts';
import { renewDatabase } from './database.ts';

interface Encoded {
  readonly type?: HeaderValues;
  readonly body: string | FormData | null;
}

// A Request gives a form its type itself, with the boundary of its parts.
function encode(body: unknown): Encoded {
  if (body === undefined) {
    return { body: null };
  }

  return body instanceof FormData
    ? { body }
    : { type: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

/** What a request of a test sends. */
export interface Sent {
  readonly body?: unknown;
  readonly headers?: HeaderValues | undefined;
}

/** Sends requests to an application without a server: `client(app).post('/v1/users', { name: 'Ada' })`. */
export class Client {
  /** The application that it calls: `await runJobs(calls.app)`. */
  readonly app: App;

  constructor(app: App) {
    this.app = app;
  }

  get(path: string, headers?: HeaderValues): Promise<Response> {
    return this.#send('GET', path, { headers });
  }

  post(path: string, body: unknown, headers?: HeaderValues): Promise<Response> {
    return this.#send('POST', path, { body, headers });
  }

  put(path: string, body: unknown, headers?: HeaderValues): Promise<Response> {
    return this.#send('PUT', path, { body, headers });
  }

  patch(path: string, body: unknown, headers?: HeaderValues): Promise<Response> {
    return this.#send('PATCH', path, { body, headers });
  }

  delete(path: string, headers?: HeaderValues): Promise<Response> {
    return this.#send('DELETE', path, { headers });
  }

  /** Any other method, such as `HEAD` or `OPTIONS`: `calls.request('OPTIONS', '/v1/users')`. */
  request(method: string, path: string, sent: Sent = {}): Promise<Response> {
    return this.#send(method, path, sent);
  }

  #send(method: string, path: string, sent: Sent): Promise<Response> {
    const { type, body } = encode(sent.body);
    const headers = { ...type, ...sent.headers };

    return this.app.fetch(new Request(`http://localhost${path}`, { method, headers, body }));
  }
}

/**
 * The value in `data` of a JSON response, checked and typed by a schema: `await answerOf(response, UserResponse)`. A
 * list takes `z.array(UserResponse)`.
 */
export async function answerOf<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
  return z.object({ data: schema }).parse(await response.json()).data;
}

/** A client of the application, for its tests. */
export function client(app: App): Client {
  return new Client(app);
}

// A server gives few connections: the API of the test before returns its own.
let last: App | undefined;

/**
 * A client of an API of its own, whose tables the migrations of the project just created:
 * `const calls = await testClient(api)`. On a server, each one erases the database of the tests, and closes the API of
 * the one before. The domains are those of `src/`, in the folder where the tests run, or of another one.
 */
export async function testClient(
  build: (config: Config) => App,
  settings: Partial<Config> = {},
  source = resolve('src'),
): Promise<Client> {
  const app = build(testConfig(settings));

  await last?.close();
  last = app;
  await serveDomains(app, source);
  await renewDatabase(app.database.driver, app.config.databaseUrl);
  await app.database.migrate();

  return new Client(app);
}
