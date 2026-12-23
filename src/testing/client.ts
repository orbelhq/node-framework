import type { Config } from '../config/index.ts';
import type { HeaderValues } from '../headers/index.ts';
import type { App } from '../http/index.ts';
import { testConfig } from './config.ts';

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

/** Sends requests to an application without a server: `client(app).post('/v1/users', { name: 'Ada' })`. */
export class Client {
  readonly #app: App;

  constructor(app: App) {
    this.#app = app;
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

  #send(method: string, path: string, sent: { body?: unknown; headers: HeaderValues | undefined }): Promise<Response> {
    const { type, body } = encode(sent.body);
    const headers = { ...type, ...sent.headers };

    return this.#app.fetch(new Request(`http://localhost${path}`, { method, headers, body }));
  }
}

/** A client of the application, for its tests. */
export function client(app: App): Client {
  return new Client(app);
}

/**
 * A client of an API of its own, whose tables the migrations of the project just created:
 * `const calls = await testClient(api)`.
 */
export async function testClient(build: (config: Config) => App, settings: Partial<Config> = {}): Promise<Client> {
  const app = build(testConfig(settings));

  await app.database.migrate();

  return new Client(app);
}
