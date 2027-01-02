import { once } from "node:events";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { type AddressInfo, Server as Listener, type Socket } from "node:net";
import type { Logger } from "../observability/logger.ts";
import type { App } from "./app.ts";
import { Exchange } from "./exchange.ts";
import type { Proxies } from "./proxies.ts";
import { Request } from "./request.ts";
import { ServerShutdown } from "./sending.ts";

const MILLISECONDS_FOR_HEADERS = 5_000;
/** The headers, then the body. */
const MILLISECONDS_FOR_A_REQUEST = 20_000;
const MILLISECONDS_BETWEEN_CHECKS = 1_000;
const MILLISECONDS_TO_END = 25_000;
/** At the end of them, for the answer to who waited too long. */
const MILLISECONDS_TO_SEND = 500;
const MILLISECONDS_BETWEEN_NOTICES = 60_000;

interface Parts {
  readonly app: App;
  readonly proxies: Proxies;
  readonly logger: Logger;
  readonly isLocal: boolean;
}

/** Listens to one port, and never leaves a request in the middle. */
export class Server {
  readonly #parts: Parts;
  readonly #running = new Set<Promise<void>>();
  readonly #server = createServer(
    {
      headersTimeout: MILLISECONDS_FOR_HEADERS,
      requestTimeout: MILLISECONDS_FOR_A_REQUEST,
      connectionsCheckingInterval: MILLISECONDS_BETWEEN_CHECKS,
    },
    (message, response) => this.#serve(message, response),
  );
  readonly #sockets = new Set<Socket>();
  #noticedAt = Number.NEGATIVE_INFINITY;

  constructor(parts: Parts) {
    this.#parts = parts;
    this.#server.on("connection", (socket) => {
      this.#sockets.add(socket);
      socket.once("close", () => this.#sockets.delete(socket));
    });
  }

  /** @returns the port, which the system chooses when 0 is asked */
  async listen(port: number): Promise<number> {
    this.#server.listen(port);

    try {
      await once(this.#server, "listening");
    } catch (cause) {
      throw new UnavailablePort(port, { cause });
    }

    return portOf(this.#server.address());
  }

  /** Nobody new enters. Who is there has its answer, in 25 seconds at most. */
  async close(): Promise<void> {
    const limits = [
      setTimeout(
        () => this.#parts.app.stopWaiting(),
        MILLISECONDS_TO_END - MILLISECONDS_TO_SEND,
      ),
      setTimeout(() => this.#cut(), MILLISECONDS_TO_END),
    ];

    // The close() of HTTP breaks each connection whose answer is still leaving.
    Listener.prototype.close.call(this.#server);
    await this.#end();
    limits.forEach(clearTimeout);
    this.#server.closeAllConnections();
  }

  #cut(): void {
    this.#parts.app.stopWaiting();

    for (const socket of this.#sockets) {
      socket.destroy(new ServerShutdown());
    }
  }

  async #end(): Promise<void> {
    while (this.#running.size > 0) {
      await Promise.allSettled(this.#running);
    }
  }

  #serve(message: IncomingMessage, response: ServerResponse): void {
    const running = this.#answer(message, response).finally(() =>
      this.#running.delete(running),
    );
    this.#running.add(running);
  }

  async #answer(
    message: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const { app, logger, isLocal } = this.#parts;
    const request = new Request(message, this.#addressOf(message));
    const exchange = new Exchange(request, isLocal);

    await logger.withContext(exchange.context(), async () => {
      const answer = await exchange.answer(app);

      // The next request of this connection goes to another program.
      response.shouldKeepAlive &&= this.#server.listening;
      await exchange.send(answer, response);
      exchange.log(answer, logger);
    });
  }

  #addressOf({ socket, headers }: IncomingMessage): string {
    const connected = socket.remoteAddress ?? "";
    const forwarded = headers["x-forwarded-for"]?.toString() ?? "";

    if (forwarded !== "" && !this.#parts.proxies.trusts(connected)) {
      this.#notice(connected);
    }

    return this.#parts.proxies.addressOf(connected, forwarded);
  }

  /** Behind a proxy that nobody declared, every visitor counts as one. */
  #notice(connected: string): void {
    const now = performance.now();

    if (now - this.#noticedAt < MILLISECONDS_BETWEEN_NOTICES) {
      return;
    }

    this.#noticedAt = now;
    this.#parts.logger.write({
      level: "warn",
      event: "proxy.not_declared",
      message: "A proxy is not in TRUSTED_PROXIES",
      fields: { "network.peer.address": connected },
    });
  }
}

class UnavailablePort extends Error {
  constructor(port: number, options: ErrorOptions) {
    super(
      `The port ${port} cannot be opened. Stop the program that uses it, or write another one in PORT.`,
      options,
    );
  }
}

/** Only a server of files gives a text. */
function portOf(address: AddressInfo | string | null): number {
  return typeof address === "object" && address !== null ? address.port : 0;
}
