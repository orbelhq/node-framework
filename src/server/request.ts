import type { IncomingMessage } from 'node:http';
import { Readable } from 'node:stream';

import { Problem } from '../problem/index.ts';

// The Host header goes into a URL: anything else than a name or an address, with a port, would change its path.
const hostPattern = /^([\w.-]+|\[[\da-f:.]+\])(:\d{1,5})?$/i;

/** The host that a request asks for, with its port; HTTP/1.0 may leave it out. */
export function requestedHost({ headers }: IncomingMessage): string {
  return headers.host ?? 'localhost';
}

/** The problem of a message that cannot become a request. */
export function malformed(message: IncomingMessage): Problem | undefined {
  // A Request never carries TRACE, which would send the headers of the client back.
  if (message.method === 'TRACE') {
    return new Problem(501, 'The API does not answer TRACE.');
  }

  const targets = [hostPattern.test(requestedHost(message)), String(message.url).startsWith('/')];

  return targets.every(Boolean) ? undefined : new Problem(400, 'The Host header or the path is not valid.');
}

function toHeaders(message: IncomingMessage): Headers {
  const headers = new Headers();

  for (const [name, value] of Object.entries(message.headers)) {
    headers.set(name, String(value));
  }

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
export function toRequest(message: IncomingMessage, signal: AbortSignal): Request {
  const method = String(message.method);
  const body = hasBody(message) ? { body: Readable.toWeb(message), duplex: 'half' } : {};
  const url = `http://${requestedHost(message)}${String(message.url)}`;

  return new Request(url, { method, headers: toHeaders(message), signal, ...body } as RequestInit);
}
