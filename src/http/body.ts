import { Problem } from '../problem/index.ts';

// The largest JSON body read, 128 KiB, unless the route takes another one.
const largestJson = 128 << 10;

// The most arrays and objects inside one another.
const mostLevels = 32;

/** The media type of a body, without its parameters. */
export function mediaType(request: Request): string {
  return (request.headers.get('Content-Type') ?? '').replace(/;.*$/s, '').trim().toLowerCase();
}

/** The `415` of a body of another type. */
export function unsupportedMedia(expected: string): Problem {
  return new Problem(415, `Send the body as ${expected}.`);
}

/** Gathers the chunks of a body up to a size, and refuses the one that goes beyond. */
class BodyBuffer {
  readonly #chunks: Uint8Array[] = [];
  readonly #largest: number;
  #size = 0;

  constructor(largest: number) {
    this.#largest = largest;
  }

  add(chunk: Uint8Array): void {
    this.#size += chunk.byteLength;

    if (this.#size > this.#largest) {
      throw new Problem(413, `The request body is larger than ${String(this.#largest)} bytes.`);
    }

    this.#chunks.push(chunk);
  }

  bytes(): Uint8Array<ArrayBuffer> {
    return Buffer.concat(this.#chunks);
  }
}

async function readBytes(request: Request, largest: number): Promise<Uint8Array<ArrayBuffer>> {
  const buffer = new BodyBuffer(largest);
  const chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array> = request.body ?? [];

  for await (const chunk of chunks) {
    buffer.add(chunk);
  }

  return buffer.bytes();
}

/** What `decode` makes of a body, read up to a size. Throws a `413` beyond, and a `400` when it cannot be decoded. */
export async function readBody<T>(
  request: Request,
  largest: number,
  decode: (bytes: Uint8Array<ArrayBuffer>) => T | Promise<T>,
): Promise<T> {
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
 * before it is read, as a form of another site would send one without asking the browser first.
 */
export async function readJson(request: Request, largest = largestJson): Promise<unknown> {
  const media = mediaType(request);

  if (!/^(application\/(.+\+)?json)?$/.test(media)) {
    throw unsupportedMedia('application/json');
  }

  return parseTyped(await readBody(request, largest, decodeText), media);
}

function parseTyped(text: string, media: string): unknown {
  if (text.trim() === '') {
    return {};
  }

  if (media === '') {
    throw unsupportedMedia('application/json');
  }

  return checkDepth(parse(text));
}

function checkDepth(body: unknown): unknown {
  let level: readonly unknown[] = [body];

  for (let depth = 0; level.some(isNest); depth += 1) {
    if (depth === mostLevels) {
      throw new Problem(400, `The request body nests more than ${String(mostLevels)} arrays or objects.`);
    }

    level = level.filter(isNest).flatMap((nest) => Object.values(nest) as unknown[]);
  }

  return body;
}

function isNest(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}
