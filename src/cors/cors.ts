import { type HeaderValues, setHeaders } from '../headers/index.ts';
import type { Middleware } from '../routing/index.ts';

/** Which sites a browser may call the API from. */
export interface CorsOptions {
  /** The origins allowed, such as `https://app.example.com`, or `*` alone for any. */
  readonly origins: readonly string[];
  /** Lets the pages of these origins send cookies. Refused with `*`: any site could then act for the user. */
  readonly credentials?: boolean;
}

const exposed = [
  'Location, ETag, Link, Deprecation, Sunset, Retry-After, RateLimit, RateLimit-Policy',
  'X-Request-Id, Idempotent-Replayed',
].join(', ');

// What an allowed preflight answers. The browser keeps it for 10 minutes.
function preflightHeaders(request: Request): HeaderValues {
  return {
    'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, PATCH, DELETE',
    'Access-Control-Allow-Headers': request.headers.get('Access-Control-Request-Headers') ?? '',
    'Access-Control-Max-Age': '600',
  };
}

function isPreflight({ method, headers }: Request): boolean {
  return method === 'OPTIONS' && headers.has('Origin') && headers.has('Access-Control-Request-Method');
}

/** The answer of the API to each origin, the same for every request. */
class CorsPolicy {
  readonly #origins: ReadonlySet<string>;
  readonly #shared: HeaderValues;

  constructor({ origins, credentials = false }: CorsOptions) {
    this.#origins = new Set(origins);
    this.#shared = {
      'Access-Control-Expose-Headers': exposed,
      ...(credentials && { 'Access-Control-Allow-Credentials': 'true' }),
    };
  }

  // With a list, a cache must keep one response per origin; the refused ones too.
  grant(origin: string | null): HeaderValues {
    if (this.#origins.has('*')) {
      return { ...this.#shared, 'Access-Control-Allow-Origin': '*' };
    }

    return this.#origins.has(String(origin)) ? { ...this.#shared, 'Access-Control-Allow-Origin': String(origin) } : {};
  }

  apply(request: Request, response: Response): Response {
    setHeaders(response, this.grant(request.headers.get('Origin')));

    if (!this.#origins.has('*')) {
      response.headers.append('Vary', 'Origin');
    }

    return response;
  }
}

/** Lets browsers call the API from other origins: `app.use(cors({ origins: ['https://app.example.com'] }))`. */
export function cors(options: CorsOptions): Middleware {
  if (options.credentials === true && options.origins.includes('*')) {
    throw new TypeError('cors: name each origin that may send cookies, never "*".');
  }

  const policy = new CorsPolicy(options);

  return async ({ request }, next) =>
    policy.apply(
      request,
      isPreflight(request) ? new Response(null, { status: 204, headers: preflightHeaders(request) }) : await next(),
    );
}
