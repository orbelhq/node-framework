import { createHash, randomBytes } from 'node:crypto';

import { Problem } from '../problem/index.ts';
import type { AnyContext, Route } from '../routing/index.ts';

/** A request with its `Idempotency-Key`. */
export interface Attempt {
  /** The row that keeps its answer: a client, a method, a path and a key. */
  readonly id: string;
  /** What it asks for. */
  readonly fingerprint: string;
  /** A mark of its own, which tells it from another request with the same key. */
  readonly owner: string;
}

// The text of the draft, `"8e03978e-…"`, or the same without its quotes, as most clients send it.
const sentKey = /^("?)([!#-[\]-~]{1,255})\1$/;

function keyOf({ headers }: Request): string {
  const key = sentKey.exec(headers.get('Idempotency-Key') ?? '')?.[2];

  if (key === undefined) {
    throw new Problem(400, 'Send an Idempotency-Key, such as a new UUID, and the same one to try again.');
  }

  return key;
}

/** Throws a `400` when a route that needs an `Idempotency-Key` gets no valid one. */
export function checkKey({ contract: { idempotent } }: Omit<Route, 'handle'>, request: Request): void {
  if (idempotent) {
    keyOf(request);
  }
}

function digest(content: string | Uint8Array): string {
  return createHash('sha256').update(content).digest('hex');
}

// JSON keeps the texts of a list apart.
function digestOf(texts: readonly unknown[]): string {
  return digest(JSON.stringify(texts));
}

// Whose key it is. Without a session nor an Authorization, every client shares the keys, which only a random one tells
// apart.
function clientOf({ request, session }: AnyContext): string {
  if (session === undefined) {
    return `header ${request.headers.get('Authorization') ?? ''}`;
  }

  const { account } = session as { readonly account?: unknown };

  if (typeof account !== 'string') {
    throw new TypeError(
      'The session of an idempotent route has an account, a text: its keys are not those of another.',
    );
  }

  return `account ${account}`;
}

// The bytes of a form change with its boundary: its fields and its files are what it asks for.
async function formDigest(form: Iterable<readonly [string, string | File]>): Promise<string> {
  const fields = await Promise.all(
    Array.from(form, async ([name, value]) => [
      name,
      typeof value === 'string' ? value : { file: digest(new Uint8Array(await value.arrayBuffer())) },
    ]),
  );

  return digestOf(fields);
}

async function bodyDigest(sent: Request): Promise<string> {
  return /^multipart\//i.test(sent.headers.get('Content-Type') ?? '')
    ? formDigest(await sent.formData())
    : digest(new Uint8Array(await sent.arrayBuffer()));
}

/** The attempt of a request whose input is read, from a copy of it whose body, if the route reads one, is not. */
export async function attemptOf(context: AnyContext, copy: Request | undefined): Promise<Attempt> {
  const { request, url } = context;
  const asked = [url.search, request.headers.get('Accept-Version'), copy && (await bodyDigest(copy))];

  return {
    id: digestOf([clientOf(context), request.method, url.pathname, keyOf(request)]),
    fingerprint: digestOf(asked),
    owner: randomBytes(16).toString('hex'),
  };
}
