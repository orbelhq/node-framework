import { promisify } from 'node:util';
import { gzip } from 'node:zlib';

import { gzipTag, setHeaders } from '../headers/index.ts';

// Below this size, in bytes, the response fits in one packet either way.
const smallest = 1024;

const compressible = /^(text\/|application\/(.+\+)?(json|xml|javascript)\b|image\/svg\+xml)/i;
const deflate = promisify(gzip);

function codingOf(codings: readonly string[], name: string): string | undefined {
  return codings.find((coding) => coding === name || coding.startsWith(`${name};`));
}

// The weight of `*` counts when gzip is not named. A weight of 0 is a refusal.
function acceptsGzip(headers: Headers): boolean {
  const codings = String(headers.get('Accept-Encoding')).toLowerCase().replace(/\s/g, '').split(',');
  const chosen = codingOf(codings, 'gzip') ?? codingOf(codings, '*');

  return chosen !== undefined && !/;q=0(\.0*)?$/.test(chosen);
}

// A stream has no Content-Length: it is sent as it comes.
function isWorthIt({ headers }: Response): boolean {
  return Number(headers.get('Content-Length')) >= smallest;
}

async function compressed(response: Response): Promise<Response> {
  const bytes = await deflate(await response.arrayBuffer());
  const tag = response.headers.get('ETag');

  return setHeaders(new Response(bytes, response), {
    'Content-Encoding': 'gzip',
    'Content-Length': String(bytes.byteLength),
    ...(tag !== null && { ETag: gzipTag(tag) }),
  });
}

// A 304 names the tag that the client holds, or a cache would not know which body is still good.
function renewed({ headers }: Request, response: Response): Response {
  response.headers.append('Vary', 'Accept-Encoding');

  const held = gzipTag(String(response.headers.get('ETag')));

  return String(headers.get('If-None-Match')).includes(held) ? setHeaders(response, { ETag: held }) : response;
}

// A response already encoded stays as it is.
function isPlainText({ headers }: Response): boolean {
  return compressible.test(String(headers.get('Content-Type'))) && !headers.has('Content-Encoding');
}

function encode(request: Request, response: Response): Response | Promise<Response> {
  response.headers.append('Vary', 'Accept-Encoding');

  return isWorthIt(response) && acceptsGzip(request.headers) ? compressed(response) : response;
}

/**
 * Compresses a text response from 1 KB for a client that accepts gzip. Vary is on every text, whatever its size: a
 * cache must not give one encoding to everybody, and a 304, whose size is not known, has the Vary of its 200.
 */
export function compress(request: Request, response: Response): Response | Promise<Response> {
  if (response.status === 304) {
    return renewed(request, response);
  }

  return isPlainText(response) ? encode(request, response) : response;
}
