import type { Caller } from "../application/caller.ts";
import type { Logger } from "../observability/logger.ts";
import type { Steps } from "../observability/steps.ts";
import type { Endpoint } from "../routing/endpoint.ts";
import { type Found, RouteTree } from "../routing/route-tree.ts";
import { checkAccept } from "./accept.ts";
import { Arguments } from "./arguments.ts";
import { readBody } from "./body.ts";
import type { Health } from "./health.ts";
import type { OutgoingResponse } from "./outgoing-response.ts";
import { internal, noRoute, notSignedIn, problemOf } from "./refusals.ts";
import type { Request } from "./request.ts";
import { TimeLimits } from "./time-limits.ts";
import { answerWith } from "./view-answer.ts";

/** The steps of a request, in their order (Y11). */
export type RequestStep =
  "route" | "caller" | "input" | "action" | "response" | "send";

/** One request on its way, with the route that it found. */
export interface Journey {
  readonly request: Request;
  readonly steps: Steps<RequestStep>;
  /** Nothing until the route is found. */
  endpoint: Endpoint | undefined;
}

/** The way of each request, from its address to its answer (Y3). */
export class App {
  readonly #health: Health;
  readonly #logger: Logger;
  readonly #routes: RouteTree;
  readonly #limits = new TimeLimits();
  readonly #arguments: ReadonlyMap<Endpoint, Arguments>;

  constructor(endpoints: readonly Endpoint[], health: Health, logger: Logger) {
    this.#health = health;
    this.#logger = logger;
    this.#routes = new RouteTree(endpoints);
    this.#arguments = new Map(
      endpoints.map((endpoint) => [endpoint, new Arguments(endpoint)]),
    );
  }

  async answer(journey: Journey): Promise<OutgoingResponse> {
    try {
      return (
        this.#health.answer(journey.request.path) ??
        (await this.#routed(journey))
      );
    } catch (error) {
      return this.#refusal(error);
    }
  }

  /** Who still waits has an answer, rather than a connection that breaks. */
  stopWaiting(): void {
    this.#limits.stopWaiting("The server stopped before the end.");
  }

  async #routed(journey: Journey): Promise<OutgoingResponse> {
    const { method, path } = journey.request;
    const found = this.#routes.find(method, path);

    if (found === undefined) {
      throw noRoute(this.#routes.methodsAt(path));
    }

    journey.endpoint = found.endpoint;

    return this.#limits.run(
      found.endpoint.conditions.seconds,
      () => this.#run(found, journey),
      (error) => this.#refusal(error),
    );
  }

  async #run(
    { endpoint, values }: Found,
    { request, steps }: Journey,
  ): Promise<OutgoingResponse> {
    steps.enter("caller");
    const caller = callerOf(endpoint, request);

    steps.enter("input");
    checkAccept(request.header("accept"));
    const { query, headers } = request;
    const body = await readBody(request, endpoint.conditions.maxBytes);
    const received = this.#arguments
      .get(endpoint)
      ?.read({ values, query, headers, body });

    steps.enter("action");
    const given = await endpoint.call.run(caller, received ?? []);

    steps.enter("response");

    return answerWith(given, request.path, endpoint);
  }

  #refusal(error: unknown): OutgoingResponse {
    const problem = problemOf(error);

    if (problem === undefined) {
      this.#logger.exception(error);
    }

    return (problem ?? internal()).response();
  }
}

/** Closed unless its route says that it is public (P1). */
function callerOf({ conditions }: Endpoint, { address }: Request): Caller {
  if (conditions.access !== "public") {
    throw notSignedIn();
  }

  return { id: "", now: Temporal.Now.instant(), address };
}
