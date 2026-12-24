import { Problem } from '../problem/index.ts';

/** The largest body read, 128 KiB of JSON or of anything else than a form, unless the route takes another one. */
export const largestJson = 128 << 10;

// The most arrays and objects inside one another.
const mostLevels = 32;

/** The media type of a body, without its parameters. */
export function mediaType(request: Request): string {
  return (request.headers.get('Content-Type') ?? '').replace(/;.*$/s, '').trim().toLowerCase();
}

/** The `415` of a body of another type. A `PATCH` also names the type that it takes (RFC 5789 §2.2). */
export function unsupportedMedia({ method }: Request, expected: string): Problem {
  const headers = method === 'PATCH' ? { 'Accept-Patch': expected } : {};

  return new Problem(415, `Send the body as ${expected}.`, { headers });
}

// A compressed body is not read: a small one could hold a huge one (RFC 9110 §8.4).
function refuseCoding({ headers }: Request): void {
  if (!/^(identity)?$/i.test(headers.get('Content-Encoding') ?? '')) {
    throw new Problem(415, 'Send the body without a Content-Encoding.', { headers: { 'Accept-Encoding': 'identity' } });
  }
}

// Without the quotes of a word, and without the texts that could hold a `;`.
function parametersOf({ headers }: Request): string {
  return (headers.get('Content-Type') ?? '').replace(/"([^";]*)"/g, '$1').replace(/"[^"]*"/g, '');
}

// A text of another charset would be read wrong, or refused with a reason that hides the real one.
function refuseCharset(request: Request): void {
  const charset = /;\s*charset\s*=\s*([^\s;]+)/i.exec(parametersOf(request))?.[1] ?? 'utf-8';

  if (!/^(utf-?8|us-ascii)$/i.test(charset)) {
    throw new Problem(415, 'Send the body in UTF-8.');
  }
}

/** Counts the bytes of a body, and refuses the chunk that goes beyond a size. */
class ByteLimit {
  readonly #largest: number;
  #size = 0;

  constructor(largest: number) {
    this.#largest = largest;
  }

  check(chunk: Uint8Array): Uint8Array {
    this.#size += chunk.byteLength;

    if (this.#size > this.#largest) {
      throw new Problem(413, `The request body is larger than ${String(this.#largest)} bytes.`);
    }

    return chunk;
  }
}

// The server never gives more bytes than the Content-Length: a body that announces few needs no count.
function isBounded({ body, headers }: Request, largest: number): boolean {
  return body === null || Number(headers.get('Content-Length') ?? Infinity) <= largest;
}

/**
 * The request, whose body fails with a `413` beyond a size, whoever reads it and however: a middleware, or a handler
 * that checks the signature of its bytes.
 */
export function limitBody(request: Request, largest: number): Request {
  if (isBounded(request, largest)) {
    return request;
  }

  const limit = new ByteLimit(largest);
  const counted = new TransformStream<Uint8Array, Uint8Array>({
    transform: (chunk, controller) => {
      controller.enqueue(limit.check(chunk));
    },
  });

  return new Request(request, { body: request.body?.pipeThrough(counted), duplex: 'half' });
}

async function readBytes(request: Request, largest: number): Promise<Uint8Array<ArrayBuffer>> {
  const limit = new ByteLimit(largest);
  const read: Uint8Array[] = [];
  const chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array> = request.body ?? [];

  for await (const chunk of chunks) {
    read.push(limit.check(chunk));
  }

  return Buffer.concat(read);
}

/** What `decode` makes of a body, read up to a size. Throws a `413` beyond, a `415`
 * when it is compressed or not in UTF-8, and a `400` when it cannot be decoded. */
export async function readBody<T>(
  request: Request,
  largest: number,
  decode: (bytes: Uint8Array<ArrayBuffer>) => T | Promise<T>,
): Promise<T> {
  refuseCoding(request);
  refuseCharset(request);

  try {
    return await decode(await readBytes(request, largest));
  } catch (cause) {
    throw cause instanceof Problem ? cause : new Problem(400, 'The request body could not be read.', { cause });
  }
}

function decodeText(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (cause) {
    throw new Problem(400, 'The request body is not valid JSON.', { cause });
  }
}

/**
 * The JSON body of a request, not checked yet: an empty one is an empty object. A body of another type is refused
 * before it is read, as a form of another site would send one without asking the browser first. So are the two formats
 * of patch: their fields are not those of the resource (RFC 6902), or their `null` removes one (RFC 7396).
 */
export async function readJson(request: Request, largest = largestJson): Promise<unknown> {
  const media = mediaType(request);

  if (!/^(application\/(?!(json|merge)-patch\+)(.+\+)?json)?$/.test(media)) {
    throw unsupportedMedia(request, 'application/json');
  }

  const text = await readBody(request, largest, decodeText);

  if (text.trim() === '') {
    return {};
  }

  if (media === '') {
    throw unsupportedMedia(request, 'application/json');
  }

  return checkDepth(parse(text));
}

function checkDepth(body: unknown): unknown {
  let level: readonly unknown[] = [body];

  for (let depth = 0; level.some(isNest); depth += 1) {
    refuseBroken(level);

    if (depth === mostLevels) {
      throw new Problem(400, `The request body nests more than ${String(mostLevels)} arrays or objects.`);
    }

    level = level.filter(isNest).flatMap((nest) => (Object.entries(nest) as [string, unknown][]).flat());
  }

  refuseBroken(level);

  return body;
}

// Half of a character, `"\ud800"`, is no text: it could be stored as another one (RFC 8259 §8.2).
function refuseBroken(values: readonly unknown[]): void {
  if (values.some((value) => typeof value === 'string' && !value.isWellFormed())) {
    throw new Problem(400, 'The request body is not valid JSON.');
  }
}

function isNest(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}
