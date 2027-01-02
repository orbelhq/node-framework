import { once } from "node:events";
import type { ServerResponse } from "node:http";
import type { Context, Logger } from "../observability/logger.ts";
import { requestId } from "../observability/request-id.ts";
import { Steps } from "../observability/steps.ts";
import { TraceContext } from "../observability/trace-context.ts";
import { USUAL_SECONDS } from "../routing/endpoint.ts";
import type { App, Journey, RequestStep } from "./app.ts";
import type { OutgoingResponse } from "./outgoing-response.ts";
import type { Request } from "./request.ts";

const HTTPS_ONLY = ["Strict-Transport-Security", "max-age=31536000"] as const;

/** One request and its answer: the headers of the core, then its line of log. */
export class Exchange {
  readonly #journey: Journey;
  readonly #id: string;
  readonly #isLocal: boolean;

  constructor(request: Request, isLocal: boolean) {
    this.#journey = {
      request,
      steps: new Steps<RequestStep>("route"),
      endpoint: undefined,
    };
    this.#id = requestId(request.header("x-request-id"));
    this.#isLocal = isLocal;
  }

  /** What each line says until the request ends. */
  context(): Context {
    const traceparent = this.#journey.request.header("traceparent");

    return { requestId: this.#id, trace: TraceContext.from(traceparent) };
  }

  answer(app: App): Promise<OutgoingResponse> {
    return app.answer(this.#journey);
  }

  /** It comes back after the last byte, or when the caller leaves. */
  async send(
    { status, content, headers }: OutgoingResponse,
    to: ServerResponse,
  ): Promise<void> {
    this.#journey.steps.enter("send");

    const size =
      status === 204 ? [] : [["Content-Length", sizeOf(content)] as const];
    const all = new Map([...headers, ...size, ...this.#coreHeaders()]);

    for (const [name, value] of all) {
      to.setHeader(name, value);
    }

    to.statusCode = status;
    to.end(content);
    await this.#leave(to);
    this.#journey.steps.end();
  }

  /** A caller that reads nothing would hold its answer for ever. */
  async #leave(to: ServerResponse): Promise<void> {
    const { endpoint } = this.#journey;
    const seconds = endpoint?.conditions.seconds ?? USUAL_SECONDS;
    const limit = setTimeout(() => to.destroy(), seconds * 1_000);

    if (!to.closed) {
      await once(to, "close");
    }

    clearTimeout(limit);
  }

  /** A program that watches the server comes back all the time (O3). */
  log(answer: OutgoingResponse, logger: Logger): void {
    const { path } = this.#journey.request;

    if (answer.status >= 400 || !path.startsWith("/health/")) {
      this.#write(answer, logger);
    }
  }

  #coreHeaders(): readonly (readonly [string, string])[] {
    return [
      ["Cache-Control", "no-store"],
      ["X-Content-Type-Options", "nosniff"],
      ["X-Request-Id", this.#id],
      ...(this.#isLocal ? [] : [HTTPS_ONLY]),
    ];
  }

  #write({ status, error }: OutgoingResponse, logger: Logger): void {
    const { request, steps, endpoint } = this.#journey;
    const known = [
      ["duration_ms", steps.milliseconds()],
      ["http.route", endpoint?.path ?? ""],
      ["error.type", error?.code ?? ""],
      ["event.reason", error?.reason ?? ""],
    ].filter(([, value]) => value !== "");

    logger.write({
      level: status >= 500 ? "error" : "info",
      event: "http.request",
      message: "HTTP request",
      fields: {
        "http.request.method": request.method,
        "url.path": request.path,
        "http.response.status_code": status,
        ...Object.fromEntries(known),
        ...steps.slowFields(),
      },
    });
  }
}

function sizeOf(content: string): string {
  return String(Buffer.byteLength(content));
}
