import type { IncomingMessage } from 'node:http';
import { Readable } from 'node:stream';

import { Problem } from '../problem/index.ts';

// The Host header goes into a URL: anything else than a name or an address, with a port, would change its path.
const hostPattern = /^([\w.-]+|\[[\da-f:.]+\])(:\d{1,5})?$/i;

// A client may name the whole URL, as it does for a proxy: its host then counts, and not the header (RFC 9112 §3.2.2).
const absoluteTarget = /^https?:\/\/([^/?]*)/i;

// A part `.` or `..`, encoded or not, and a `\\`, that a URL reads as a slash: a proxy would have checked another path.
const ambiguousPath = /^[^?]*(\\|\/(\.|%2e){1,2}([/?]|$))/i;

// A target has no fragment (RFC 9112 §3.2): a proxy would check a path that ends with it, and a URL drops it.
const targetPath = /^\/[^#]*$/;

/** The host that a request names, with its port; HTTP/1.0 may leave it out. */
export function namedHost({ url, headers }: IncomingMessage): string | undefined {
  return absoluteTarget.exec(String(url))?.[1] ?? headers.host;
}

function requestedHost(message: IncomingMessage): string {
  return namedHost(message) ?? 'localhost';
}

// Of two hosts, a proxy could have checked one and the API read the other (RFC 9112 §3.2).
function namesOneHost({ headersDistinct }: IncomingMessage): boolean {
  return (headersDistinct['host'] ?? []).length <= 1;
}

/** The path that a request asks for, with its query. */
export function requestedPath({ url }: IncomingMessage): string {
  return String(url)
    .replace(absoluteTarget, '')
    .replace(/^(?=\?|$)/, '/');
}

/** Whether a request asks about the server and not about one of its paths (RFC 9110 §9.3.7). */
export function asksServer({ method, url }: IncomingMessage): boolean {
  return method === 'OPTIONS' && url === '*';
}

// The pattern lets a port through that no server has.
function isHost(host: string): boolean {
  return hostPattern.test(host) && URL.canParse(`http://${host}`);
}

/** The problem of a message that cannot become a request. */
export function malformed(message: IncomingMessage): Problem | undefined {
  // A Request never carries TRACE, which would send the headers of the client back.
  if (message.method === 'TRACE') {
    return new Problem(501, 'The API does not answer TRACE.');
  }

  const targets = [
    namesOneHost(message),
    isHost(requestedHost(message)),
    asksServer(message) || targetPath.test(requestedPath(message)),
  ];

  return targets.every(Boolean) ? ambiguous(message) : new Problem(400, 'The Host header or the path is not valid.');
}

// A URL would drop these parts, and serve another path than the one that was asked for.
function ambiguous(message: IncomingMessage): Problem | undefined {
  const path = requestedPath(message);

  return ambiguousPath.test(path) ? new Problem(404, `No route matches ${JSON.stringify(path)}.`) : undefined;
}

/** What the listener adds to a message: the id that its lines of the log have, and what aborts its request. */
export interface Tracking {
  readonly id: string;
  readonly signal: AbortSignal;
}

function toHeaders(message: IncomingMessage, id: string): Headers {
  const headers = new Headers();

  for (const [name, value] of Object.entries(message.headers)) {
    headers.set(name, String(value));
  }

  headers.set('Host', requestedHost(message));
  headers.set('X-Request-Id', id);

  return headers;
}

function announcesBody({ headers }: IncomingMessage): boolean {
  return headers['transfer-encoding'] !== undefined || Number(headers['content-length']) > 0;
}

/** Whether the request of the message has a body: the one that a GET sends is ignored. */
export function hasBody(message: IncomingMessage): boolean {
  return !['GET', 'HEAD'].includes(String(message.method)) && announcesBody(message);
}

/** The request of a message of `node:http` that is not malformed, its body still to be read, until the signal. */
export function toRequest(message: IncomingMessage, { id, signal }: Tracking): Request {
  const method = String(message.method);
  const body = hasBody(message) ? { body: Readable.toWeb(message), duplex: 'half' } : {};
  const url = `http://${requestedHost(message)}${requestedPath(message)}`;

  return new Request(url, { method, headers: toHeaders(message, id), signal, ...body } as RequestInit);
}
