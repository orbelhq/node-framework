import { Problem } from '../problem/index.ts';
import { type Exchange, type Route, RouteTree } from '../routing/index.ts';
import type { Fields } from './message.ts';
import { jsonResult, textResult, type Toolbox } from './server.ts';
import { ArgumentError, Tool } from './tool.ts';

/** Sends a request through the whole API, its middlewares included. */
export type Send = (exchange: Exchange) => Promise<Response>;

async function readResult(response: Response): Promise<Fields> {
  const { status, headers } = response;
  const text = await response.text();
  const result = String(headers.get('Content-Type')).includes('json') ? jsonResult : textResult;

  return result(text === '' ? `Done: ${String(status)}, without a body.` : text, status >= 400);
}

async function isOpenTo({ contract: { session } }: Route, request: Request): Promise<boolean> {
  await session?.authenticate(request);

  return true;
}

// Only a refusal closes a tool: a store of sessions that fails is an error of the server.
function closedBy(error: unknown): false {
  if (error instanceof Problem) {
    return false;
  }

  throw error;
}

/** The routes of an API as tools: a call is the request of its route, with the credentials of the message. */
export class RouteTools implements Toolbox<Exchange> {
  readonly #send: Send;
  readonly #tools = new Map<string, Tool>();
  readonly #tree = new RouteTree<Route>();

  constructor(send: Send) {
    this.#send = send;
  }

  /** Whether a route is a tool. Without one, the API has no such server. */
  get isOpen(): boolean {
    return this.#tools.size > 0;
  }

  /** Adds a route, a tool only when its contract says so: the others tell where a path really leads. */
  add(route: Route): void {
    this.#tree.add(route, route);

    if (route.contract.mcp === true) {
      this.#addTool(new Tool(route));
    }
  }

  #addTool(tool: Tool): void {
    if (this.#tools.has(tool.name)) {
      throw new TypeError(`Two routes make the same tool ${tool.name}.`);
    }

    this.#tools.set(tool.name, tool);
  }

  /** The tools that the request may call. */
  async list({ request }: Exchange): Promise<readonly Fields[]> {
    const tools = [...this.#tools.values()];
    const open = await Promise.all(tools.map(({ route }) => isOpenTo(route, request).catch(closedBy)));

    return tools.filter((_tool, index) => open[index]).map((tool) => tool.describe());
  }

  call(name: string, given: Fields, exchange: Exchange): Promise<Fields> | undefined {
    const tool = this.#tools.get(name);

    return tool && this.#reach(tool, given, exchange);
  }

  // `/users/{slug}` with the slug `me` would lead to a route `/users/me`, which may be no tool.
  async #reach(tool: Tool, given: Fields, exchange: Exchange): Promise<Fields> {
    const request = tool.toRequest(exchange.request, given);
    const url = new URL(request.url);

    if (!this.#leadsTo(tool.route, url)) {
      throw new ArgumentError('These arguments lead to another route.');
    }

    return readResult(await this.#send({ ...exchange, request, url }));
  }

  #leadsTo(route: Route, { pathname }: URL): boolean {
    return this.#tree.match(pathname)?.endpoints.get(route.method)?.target === route;
  }
}
