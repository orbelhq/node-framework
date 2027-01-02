import { once } from "node:events";
import { type IncomingMessage, request } from "node:http";
import { connect, type Socket } from "node:net";
import { text as textOf } from "node:stream/consumers";
import type { TestContext } from "node:test";
import { view } from "../../src/application/view.ts";
import { text } from "../../src/domain/index.ts";
import { App } from "../../src/http/app.ts";
import { Health } from "../../src/http/health.ts";
import { Proxies } from "../../src/http/proxies.ts";
import { Server } from "../../src/http/server.ts";
import type { Endpoint } from "../../src/routing/endpoint.ts";
import { WrittenLogs } from "../observability/lines.ts";

export interface Sent {
  readonly method?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
}

interface Received {
  readonly status: number | undefined;
  readonly headers: IncomingMessage["headers"];
  readonly body: string;
}

interface Running {
  readonly server: Server;
  readonly port: number;
  readonly health: Health;
  readonly logs: WrittenLogs;
}

/** A server that really listens, and ends with its test. */
export class ListeningServer {
  readonly server: Server;
  readonly health: Health;
  readonly logs: WrittenLogs;
  readonly #port: number;

  private constructor({ server, port, health, logs }: Running) {
    this.server = server;
    this.health = health;
    this.logs = logs;
    this.#port = port;
  }

  static async start(
    context: TestContext,
    endpoints: readonly Endpoint[] = [],
    isLocal = false,
  ): Promise<ListeningServer> {
    const logs = new WrittenLogs();
    const health = new Health();
    const { logger } = logs;
    const app = new App(endpoints, health, logger);
    const proxies = new Proxies(["127.0.0.2"]);
    const server = new Server({ app, proxies, logger, isLocal });
    const port = await server.listen(0);
    context.after(() => server.close());

    return new ListeningServer({ server, port, health, logs });
  }

  async call(path: string, sent: Sent = {}): Promise<Received> {
    const message = await this.#send(path, sent);

    return {
      status: message.statusCode,
      headers: message.headers,
      body: await textOf(message),
    };
  }

  #send(
    path: string,
    { method = "GET", headers = {}, body = "" }: Sent,
  ): Promise<IncomingMessage> {
    const { promise, resolve, reject } =
      Promise.withResolvers<IncomingMessage>();
    const to = { host: "127.0.0.1", port: this.#port, agent: false, path };
    request({ ...to, method, headers }, resolve)
      .on("error", reject)
      .end(body);

    return promise;
  }

  /** A connection, for what no client of HTTP would write. */
  connect(): Socket {
    return connect(this.#port, "127.0.0.1");
  }
}

/** Its answer is far longer than what a connection keeps. */
export class ShowLongText {
  readonly view = view({ text: text(0, 50_000_000) });
  readonly #text: string;

  constructor(length = 20_000_000) {
    this.#text = "a".repeat(length);
  }

  async run(): Promise<{ readonly text: string }> {
    return { text: this.#text };
  }
}

/** The clock of the program, that only the test moves. */
export function stopTime(context: TestContext): (seconds: number) => void {
  const { timers } = context.mock;
  timers.enable({ apis: ["setTimeout"] });

  return (seconds) => timers.tick(seconds * 1_000);
}

/** It comes back when the answer of `/v1/texts` arrives, and reads none of it. */
export async function neverRead(
  server: ListeningServer,
  requests = "POST /v1/texts HTTP/1.1\r\nHost: a\r\n\r\n",
): Promise<Socket> {
  const socket = server.connect();
  socket.write(requests);
  await once(socket, "readable");

  return socket;
}
