import { Problem } from '../problem/index.ts';

// The largest JSON body read, 1 MB.
const largestBody = 1 << 20;

function mediaType(request: Request): string {
  return (request.headers.get('Content-Type') ?? '').replace(/;.*$/s, '').trim().toLowerCase();
}

function unsupportedMedia(): Problem {
  return new Problem(415, 'Send the body as application/json.');
}

/** Gathers the chunks of a body up to a size, and refuses the one that goes beyond. */
class BodyBuffer {
  readonly #chunks: Uint8Array[] = [];
  #size = 0;

  add(chunk: Uint8Array): void {
    this.#size += chunk.byteLength;

    if (this.#size > largestBody) {
      throw new Problem(413, 'The request body is larger than 1 MB.');
    }

    this.#chunks.push(chunk);
  }

  text(): string {
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(this.#chunks));
  }
}

async function readText(request: Request): Promise<string> {
  const buffer = new BodyBuffer();

  const chunks: AsyncIterable<Uint8Array> | Iterable<Uint8Array> = request.body ?? [];

  for await (const chunk of chunks) {
    buffer.add(chunk);
  }

  return buffer.text();
}

async function readBody(request: Request): Promise<string> {
  try {
    return await readText(request);
  } catch (cause) {
    throw cause instanceof Problem ? cause : new Problem(400, 'The request body could not be read.', { cause });
  }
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
export async function readJson(request: Request): Promise<unknown> {
  const media = mediaType(request);

  if (!/^(application\/(.+\+)?json)?$/.test(media)) {
    throw unsupportedMedia();
  }

  return parseTyped(await readBody(request), media);
}

function parseTyped(text: string, media: string): unknown {
  if (text.trim() === '') {
    return {};
  }

  if (media === '') {
    throw unsupportedMedia();
  }

  return parse(text);
}
