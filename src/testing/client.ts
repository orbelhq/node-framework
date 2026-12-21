import type { HeaderValues } from '../headers/index.ts';
import type { App } from '../http/index.ts';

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
    const json = sent.body === undefined ? {} : { 'Content-Type': 'application/json' };
    const body = sent.body === undefined ? null : JSON.stringify(sent.body);
    const headers = { ...json, ...sent.headers };

    return this.#app.fetch(new Request(`http://localhost${path}`, { method, headers, body }));
  }
}

/** A client of the application, for its tests. */
export function client(app: App): Client {
  return new Client(app);
}
