import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { type App, problemResponse, requestId } from '../http/index.ts';
import type { LogFields } from '../log/index.ts';
import { Problem } from '../problem/index.ts';
import { asksServer, hasBody, malformed, namedHost, requestedPath, toRequest, type Tracking } from './request.ts';

/** Whether a host is this computer: `localhost` or a loopback address. */
export function isLoopback(host: string): boolean {
  return /^(localhost|127(\.\d{1,3}){3}|\[?::1\]?)$/i.test(host);
}

// A page whose DNS name was rebound to this computer could read an API in debug: the host is always checked there.
function checksHost({ config }: App, message: IncomingMessage): boolean {
  const isProbe = /^\/(health|ready)\/?(\?|$)/.test(requestedPath(message));

  return !isProbe && (config.debug || config.hosts.length > 0);
}

// `[::1]:8000` and `API.example.com` as the settings write them: `::1`, `api.example.com`.
function hostName(host: string): string {
  return host.replace(/^\[|\]$/g, '').toLowerCase();
}

function isOwn({ config }: App, message: IncomingMessage): boolean {
  const host = hostName((namedHost(message) ?? '').replace(/:\d+$/, ''));

  return isLoopback(host) || config.hosts.map(hostName).includes(host);
}

function misdirected(app: App, message: IncomingMessage): Problem | undefined {
  const isAnswered = !checksHost(app, message) || isOwn(app, message);

  return isAnswered ? undefined : new Problem(421, 'This API does not answer this host.');
}

// `OPTIONS *` is a ping of the server: it reaches neither the application nor its log.
async function answer(app: App, message: IncomingMessage, tracking: Tracking): Promise<Response> {
  const refusal = malformed(message) ?? misdirected(app, message);

  if (refusal) {
    return problemResponse(refusal);
  }

  return asksServer(message)
    ? new Response(null, { status: 204 })
    : app.fetch(toRequest(message, tracking), message.socket.remoteAddress);
}

async function send({ status, headers, body }: Response, out: ServerResponse): Promise<void> {
  // The connection was cut before the answer: `watch` said so when it was the server that did.
  if (out.destroyed) {
    await body?.cancel();

    return;
  }

  out.statusCode = status;
  out.setHeaders(headers);

  await (body === null ? out.end() : pipeline(Readable.fromWeb(body), out));
}

function hasLeft(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ERR_STREAM_PREMATURE_CLOSE';
}

// The rest of a body that was refused, or ignored, would hold the next request of the connection.
function closeAfterUnread(message: IncomingMessage, out: ServerResponse): void {
  if (hasBody(message) && !message.readableEnded) {
    out.setHeader('Connection', 'close');
  }
}

// Aborts once the client has left, or when the connection is cut: the answer is late, or the server stops without it.
function watch({ config }: App, out: ServerResponse, fields: LogFields): AbortSignal {
  const controller = new AbortController();
  const late = setTimeout(() => {
    config.logger.warn('response cut after WRITE_TIMEOUT', fields);
    out.destroy();
  }, config.timeouts.write * 1000);

  out.once('close', () => {
    clearTimeout(late);

    if (!out.writableFinished) {
      controller.abort();
    }
  });

  return controller.signal;
}

async function serve(app: App, message: IncomingMessage, out: ServerResponse): Promise<void> {
  const id = requestId(String(message.headers['x-request-id'] ?? ''));
  // The query may hold a secret.
  const fields = { request_id: id, method: message.method, path: requestedPath(message).replace(/\?.*$/, '') };

  try {
    const response = await answer(app, message, { id, signal: watch(app, out, fields) });

    closeAfterUnread(message, out);
    await send(response, out);
  } catch (error) {
    // The client left, or the body of the response failed: the response is cut, never ended as if it were whole.
    app.config.logger[hasLeft(error) ? 'debug' : 'warn']('response cut', { ...fields, error });
    out.destroy();
  }
}

/** Answers the messages of `node:http` with the application. */
export function createListener(app: App): RequestListener {
  return (message, out) => {
    void serve(app, message, out);
  };
}
