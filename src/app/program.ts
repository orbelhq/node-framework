import { setTimeout as wait } from "node:timers/promises";
import {
  type Given,
  type LogSettings,
  logSettings,
  type ServerSettings,
  serverSettings,
} from "../config/core-settings.ts";
import { Settings } from "../config/settings.ts";
import { App } from "../http/app.ts";
import { Health } from "../http/health.ts";
import { Proxies } from "../http/proxies.ts";
import { Server } from "../http/server.ts";
import { HiddenFields } from "../observability/hidden-fields.ts";
import { lowestLevel } from "../observability/level.ts";
import { Log } from "../observability/log.ts";
import { Logger } from "../observability/logger.ts";
import type { Output } from "../observability/output.ts";
import { Steps } from "../observability/steps.ts";
import type { Endpoint } from "../routing/endpoint.ts";
import { checkEndpoint } from "../routing/route-check.ts";
import { Router } from "../routing/router.ts";
import type { Connect } from "./kernel.ts";

const MILLISECONDS_OF_NOTICE = 5_000;

type StartStep = "logs" | "settings" | "assembly" | "checks" | "listen";

/** What it builds after an `await` would come too late to be checked. */
class AsyncConnect extends TypeError {
  constructor() {
    super("The function given to run() builds the domains: it has no async.");
  }
}

/** The API of a project, from its start to its stop (Y1, Y9). */
export class Program {
  readonly logger: Logger;
  readonly #given: Given;
  readonly #hidden: HiddenFields;
  readonly #steps = new Steps<StartStep>("logs");
  readonly #health = new Health();
  #server: Server | undefined;
  #noticeMilliseconds = MILLISECONDS_OF_NOTICE;

  constructor(given: Given, output: Output) {
    const { service, level, hiddenFields }: LogSettings = logSettings(given);

    this.#given = given;
    this.#hidden = new HiddenFields(hiddenFields);
    this.logger = new Logger(output, service, lowestLevel(level));
  }

  async start(connect: Connect): Promise<void> {
    this.#steps.enter("settings");
    const settings = serverSettings(this.#given);

    if (settings.isLocal) {
      // No machine in front has to send its requests elsewhere.
      this.#noticeMilliseconds = 0;
    }

    const proxies = new Proxies(settings.trustedProxies);

    this.#steps.enter("assembly");
    const endpoints = this.#assemble(connect);

    this.#steps.enter("checks");
    endpoints.forEach(checkEndpoint);
    const app = new App(endpoints, this.#health, this.logger);

    this.#steps.enter("listen");

    await this.#listen(app, proxies, settings);
  }

  /** In the order `not_ready`, `close`, `drain`, `flush`. */
  async stop(): Promise<void> {
    this.#health.stop();
    await wait(this.#noticeMilliseconds);
    await this.#server?.close();
    this.#say("sys_shutdown", "The server stops");
    await this.logger.close();
  }

  #assemble(connect: Connect): readonly Endpoint[] {
    const endpoints: Endpoint[] = [];

    const built: unknown = connect({
      route: new Router(endpoints),
      settings: new Settings(this.#given),
      log: new Log(this.logger, this.#hidden),
    });

    if (built instanceof Promise) {
      throw new AsyncConnect();
    }

    return endpoints;
  }

  async #listen(
    app: App,
    proxies: Proxies,
    { port, isLocal }: ServerSettings,
  ): Promise<void> {
    const { logger } = this;
    const server = new Server({ app, proxies, logger, isLocal });

    await server.listen(port);
    this.#server = server;
    this.#steps.end();
    this.#say("sys_startup", "The server is ready", this.#steps.fields());
  }

  #say(
    event: string,
    message: string,
    fields: Readonly<Record<string, number>> = {},
  ): void {
    this.logger.write({ level: "info", event, message, fields });
  }
}
