import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { type AddressInfo, isIPv6 } from 'node:net';

import type { App } from '../http/index.ts';
import { createListener, isLoopback } from './listener.ts';

// The time a client has to send its headers, then its whole request: a slow one cannot hold a connection forever.
const timeouts = { headersTimeout: 10_000, requestTimeout: 60_000 };

// The time that the requests in flight have to finish once the server stops.
const shutdownTimeout = 10_000;

// A session that no client uses again stays on the disk until then.
const pruneInterval = 3_600_000;

function urlOf({ address, port }: AddressInfo): string {
  return `http://${isIPv6(address) ? `[${address}]` : address}:${String(port)}`;
}

/** Listens on the host and the port of the configuration; the port 0 takes a free one. */
export async function listen(app: App): Promise<Server> {
  const { host, port, debug, logger } = app.config;

  await app.open();

  const server = createServer(timeouts, createListener(app)).listen(port, host);

  await once(server, 'listening');
  logger.info('serving', { url: urlOf(server.address() as AddressInfo) });

  if (debug && !isLoopback(host)) {
    logger.warn('APP_DEBUG shows /docs, /openapi.json and the internal errors to every network: turn it off.');
  }

  return server;
}

/** Stops listening, then waits for the requests in flight, for a time. */
export async function shutdown(server: Server, timeout = shutdownTimeout): Promise<void> {
  const deadline = setTimeout(server.closeAllConnections.bind(server), timeout);
  // A client keeps its connection once it is answered: it would hold the server until its own timeout.
  const sweep = setInterval(server.closeIdleConnections.bind(server), 50);

  server.close();
  await once(server, 'close');
  clearTimeout(deadline);
  clearInterval(sweep);
}

// A second signal finds no listener: it stops the process at once.
async function stopSignal(): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  const stop = (): void => {
    process.off('SIGINT', stop).off('SIGTERM', stop);
    resolve(undefined);
  };

  process.on('SIGINT', stop).on('SIGTERM', stop);
  await promise;
}

/** Removes the values of the cache whose time is over. A cache that fails is a warning: the API still answers. */
export function pruneCache({ cache, config: { logger } }: App): void {
  cache.prune().catch((error: unknown) => {
    logger.warn('the cache cannot be pruned', { error });
  });
}

/**
 * Serves the application until the process gets a SIGINT or a SIGTERM, then lets the requests in flight finish, for
 * up to 10 seconds, and closes the application.
 */
export async function run(app: App): Promise<void> {
  const server = await listen(app);

  const pruning = setInterval(pruneCache, pruneInterval, app);

  await stopSignal();
  clearInterval(pruning);
  await shutdown(server);
  await app.close();
}
