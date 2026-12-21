import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { type App, problemResponse } from '../http/index.ts';
import { Problem } from '../problem/index.ts';
import { hasBody, malformed, requestedHost, toRequest } from './request.ts';

/** Whether a host is this computer: `localhost` or a loopback address. */
export function isLoopback(host: string): boolean {
  return /^(localhost|127(\.\d{1,3}){3}|\[?::1\]?)$/i.test(host);
}

// Out of debug, a proxy on this computer may forward any Host.
function isDebugOnLoopback({ config }: App): boolean {
  return config.debug && isLoopback(config.host);
}

// A page whose DNS name was rebound to 127.0.0.1 could read an API in debug: only a local Host is answered.
function misdirected(app: App, message: IncomingMessage): Problem | undefined {
  const host = requestedHost(message).replace(/:\d+$/, '');

  return isDebugOnLoopback(app) && !isLoopback(host)
    ? new Problem(421, 'This API only answers on localhost.')
    : undefined;
}

async function answer(app: App, message: IncomingMessage): Promise<Response> {
  const refusal = malformed(message) ?? misdirected(app, message);

  return refusal ? problemResponse(refusal) : app.fetch(toRequest(message), message.socket.remoteAddress);
}

async function send({ status, headers, body }: Response, out: ServerResponse): Promise<void> {
  out.statusCode = status;
  out.setHeaders(headers);

  await (body === null ? out.end() : pipeline(Readable.fromWeb(body), out));
}

// The rest of a body that was refused, or ignored, would hold the next request of the connection.
function closeAfterUnread(message: IncomingMessage, out: ServerResponse): void {
  if (hasBody(message) && !message.readableEnded) {
    out.setHeader('Connection', 'close');
  }
}

async function serve(app: App, message: IncomingMessage, out: ServerResponse): Promise<void> {
  try {
    const response = await answer(app, message);

    closeAfterUnread(message, out);
    await send(response, out);
  } catch (error) {
    // The client left, or the body of the response failed: the response is cut, never ended as if it were whole.
    app.config.logger.warn('response cut', { error });
    out.destroy();
  }
}

/** Answers the messages of `node:http` with the application. */
export function createListener(app: App): RequestListener {
  return (message, out) => {
    void serve(app, message, out);
  };
}
