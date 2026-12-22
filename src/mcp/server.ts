import type { Info } from '../openapi/index.ts';
import { Problem } from '../problem/index.ts';
import { type Exchange, type Route, RouteTree } from '../routing/index.ts';
import { type Call, type Fields, handshakes, idOf, isFields, readCall, RpcError, versions } from './message.ts';
import { ArgumentError, Tool } from './tool.ts';

/** Sends a request through the whole API, its middlewares included. */
export type Send = (exchange: Exchange) => Promise<Response>;

/** What the server answers: a JSON-RPC message, or nothing to a notification. */
export interface McpAnswer {
  readonly status: number;
  readonly message?: Fields;
}

type Answerer = (call: Call, exchange: Exchange) => Fields | Promise<Fields>;

const capabilities = { tools: {} };

// What a list holds depends on the session of its request: no cache shares it.
const uncached = { ttlMs: 0, cacheScope: 'private' };

function toolResult(text: string, isError: boolean): Fields {
  return { content: [{ type: 'text', text }], isError };
}

async function readResult(response: Response): Promise<Fields> {
  const text = await response.text();

  return toolResult(text === '' ? `Done: ${String(response.status)}, without a body.` : text, response.status >= 400);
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

// The agent reads the message of its mistake as a result, so that it can call again.
function refusal(error: unknown): Fields {
  if (error instanceof ArgumentError) {
    return toolResult(error.message, true);
  }

  throw error;
}

function unknownMethod({ method, standalone }: Call): RpcError {
  return new RpcError(`The server has no method ${method}.`, { code: -32601, status: standalone ? 404 : 200 });
}

function checkArguments(given: unknown): Fields {
  if (!isFields(given)) {
    throw new RpcError('The arguments are not an object.', { code: -32602, status: 200 });
  }

  return given;
}

// A client that asks for a version that the server does not speak gets the latest one, and leaves if it cannot.
function agreeOn(requested: unknown): string {
  return handshakes.find((version) => version === requested) ?? handshakes[0];
}

function failed(id: unknown, error: unknown): McpAnswer {
  if (!(error instanceof RpcError)) {
    throw error;
  }

  const { code, status, more } = error.init;

  return { status, message: { jsonrpc: '2.0', id, error: { code, message: error.message, ...more } } };
}

/**
 * The routes of an API as tools of the Model Context Protocol. It keeps no session: each request stands alone, so any
 * instance of the API answers it.
 */
export class McpServer {
  readonly #info: Info;
  readonly #send: Send;
  readonly #tools = new Map<string, Tool>();
  readonly #tree = new RouteTree<Route>();
  readonly #handshake: ReadonlyMap<string, Answerer>;
  readonly #standalone: ReadonlyMap<string, Answerer>;

  constructor(info: Info, send: Send) {
    const shared: readonly (readonly [string, Answerer])[] = [
      ['tools/list', (_call, { request }) => this.#list(request)],
      ['tools/call', ({ params }, exchange) => this.#call(params, exchange)],
    ];

    this.#info = info;
    this.#send = send;
    this.#standalone = new Map([
      ...shared,
      ['server/discover', () => ({ supportedVersions: versions, capabilities, ...uncached })],
    ]);
    this.#handshake = new Map([...shared, ['ping', () => ({})], ['initialize', ({ params }) => this.#open(params)]]);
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

  /** Answers a message, parsed but not checked. */
  async answer(exchange: Exchange, message: unknown): Promise<McpAnswer> {
    const id = idOf(message);

    try {
      const call = readCall(exchange.request.headers, message);

      return call
        ? { status: 200, message: { jsonrpc: '2.0', id, result: await this.#run(call, exchange) } }
        : { status: 202 };
    } catch (error) {
      return failed(id, error);
    }
  }

  async #run(call: Call, exchange: Exchange): Promise<Fields> {
    const result = await this.#find(call)(call, exchange);

    return { ...result, resultType: 'complete', _meta: { 'io.modelcontextprotocol/serverInfo': this.#serverInfo() } };
  }

  #find(call: Call): Answerer {
    const answerer = (call.standalone ? this.#standalone : this.#handshake).get(call.method);

    if (answerer === undefined) {
      throw unknownMethod(call);
    }

    return answerer;
  }

  #serverInfo(): Fields {
    return { name: this.#info.title, version: this.#info.version };
  }

  #open({ protocolVersion }: Fields): Fields {
    return { protocolVersion: agreeOn(protocolVersion), capabilities, serverInfo: this.#serverInfo() };
  }

  async #list(request: Request): Promise<Fields> {
    const tools = [...this.#tools.values()];
    const open = await Promise.all(tools.map(({ route }) => isOpenTo(route, request).catch(closedBy)));

    return { tools: tools.filter((_tool, index) => open[index]).map((tool) => tool.describe()), ...uncached };
  }

  async #call(params: Fields, exchange: Exchange): Promise<Fields> {
    const tool = this.#toolOf(params['name']);
    const given = checkArguments(params['arguments'] ?? {});

    try {
      return await this.#reach(tool, tool.toRequest(exchange.request, given), exchange);
    } catch (error) {
      return refusal(error);
    }
  }

  #toolOf(name: unknown): Tool {
    const tool = this.#tools.get(String(name));

    if (tool === undefined) {
      throw new RpcError('The server has no such tool.', { code: -32602, status: 200 });
    }

    return tool;
  }

  // `/users/{slug}` with the slug `me` would lead to a route `/users/me`, which may be no tool.
  async #reach({ route }: Tool, request: Request, exchange: Exchange): Promise<Fields> {
    const url = new URL(request.url);

    if (!this.#leadsTo(route, url)) {
      throw new ArgumentError('These arguments lead to another route.');
    }

    return readResult(await this.#send({ ...exchange, request, url }));
  }

  #leadsTo(route: Route, { pathname }: URL): boolean {
    return this.#tree.match(pathname)?.endpoints.get(route.method)?.target === route;
  }
}
