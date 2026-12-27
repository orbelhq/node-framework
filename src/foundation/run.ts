import { once } from 'node:events';
import { createServer, type Server, type ServerOptions } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { Timeouts } from '../config/index.ts';
import { type App, logOf, serveDomains } from '../http/index.ts';
import { createListener, isLoopback } from './listener.ts';
import { Stop } from './stop.ts';

// A session that no client uses again stays on the disk until then.
const pruneInterval = 3_600_000;

const closeTimeout = 2000;

// A slow client cannot hold a connection forever. Node.js looks at the late requests this often.
function serverOptions({ readHeader, read, idle }: Timeouts): ServerOptions {
  return {
    headersTimeout: Math.min(readHeader, read) * 1000,
    requestTimeout: read * 1000,
    keepAliveTimeout: idle * 1000,
    connectionsCheckingInterval: 1000,
  };
}

/** Where a server that listens on this address answers. */
export function urlOf({ address, family, port }: AddressInfo): string {
  return `http://${family === 'IPv6' ? `[${address}]` : address}:${String(port)}`;
}

// The log holds no address: only the display of a developer says where to go.
function logServing(app: App, address: AddressInfo): void {
  logOf(app).write('info', 'serving', { fields: { port: address.port }, shown: urlOf(address) });
}

/** Listens on the host and the port of the configuration; the port 0 takes a free one. */
export async function listen(app: App): Promise<Server> {
  const { logger } = app;
  const { host, port, debug, timeouts } = app.config;

  await app.open();

  const server = createServer(serverOptions(timeouts), createListener(app)).listen(port, host);

  await once(server, 'listening');
  logServing(app, server.address() as AddressInfo);

  if (debug && !isLoopback(host)) {
    logger.warn('APP_DEBUG shows /docs, /openapi.json and the internal errors to every network: turn it off.');
  }

  return server;
}

/** Stops listening, then waits for the requests in flight, for a time in milliseconds. */
export async function shutdown(server: Server, timeout: number): Promise<void> {
  const deadline = setTimeout(server.closeAllConnections.bind(server), timeout);
  // A client keeps its connection once it is answered: it would hold the server until its own timeout.
  const sweep = setInterval(server.closeIdleConnections.bind(server), 50);

  server.close();
  await once(server, 'close');
  clearTimeout(deadline);
  clearInterval(sweep);
}

/** Removes what has expired. A failure is a warning: the API still answers. */
export function prune(app: App): void {
  app.prune().catch((error: unknown) => {
    app.logger.warn('what has expired cannot be removed', { error });
  });
}

/**
 * Closes the application. The connections of a database that answers close at once: one that is frozen would hold the
 * process without end.
 */
export async function close(app: App): Promise<void> {
  const late = setTimeout(() => {
    app.logger.warn('the database does not close its connections: the process stops without it');
    process.exit(1);
  }, closeTimeout);

  try {
    await app.close();
  } finally {
    clearTimeout(late);
  }
}

/**
 * Serves the application, with the domains of the folder of `src/main.ts`: `run(api(config), import.meta.dirname)`.
 * At a SIGINT or a SIGTERM, it lets the requests in flight finish, for up to `SHUTDOWN_TIMEOUT` seconds, and closes it,
 * for up to 2 seconds more. An error that nobody caught is logged and stops the server the same way, and the process
 * then exits with the code 1: what the error left behind is not known.
 */
export async function run(app: App, source: string): Promise<void> {
  await serveDomains(app, source);

  const server = await listen(app);
  const stop = new Stop(app.logger);
  const pruning = setInterval(prune, pruneInterval, app);

  await stop.asked();
  clearInterval(pruning);
  app.logger.info('shutting down');
  await shutdown(server, app.config.timeouts.shutdown * 1000);

  if (stop.hasFailed) {
    process.exit(1);
  }

  await close(app);
  stop.release();
}
