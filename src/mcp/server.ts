import { type Call, type Fields, idOf, isFields, readCall, RpcError, versions } from './message.ts';
import { ArgumentError } from './tool.ts';

/** Who the server says it is. */
export interface ServerInfo {
  readonly name: string;
  readonly version: string;
}

/** What an agent may list and call. The context says who asks: a request, or nothing for a command. */
export interface Toolbox<Context> {
  readonly list: (context: Context) => Promise<readonly Fields[]>;
  /** Runs a tool, or gives `undefined` for a name that no tool has. */
  readonly call: (name: string, given: Fields, context: Context) => Promise<Fields> | undefined;
}

type Answerer<Context> = (params: Fields, context: Context) => Fields | Promise<Fields>;

/** The result of a tool that answers a text. */
export function textResult(text: string, isError: boolean): Fields {
  return { content: [{ type: 'text', text }], isError };
}

/** The result of a tool that answers JSON: its text, and its value too when it is an object. */
export function jsonResult(text: string, isError: boolean): Fields {
  const value: unknown = JSON.parse(text);

  return { ...textResult(text, isError), ...(isFields(value) && { structuredContent: value }) };
}

// The agent reads the message of its mistake as a result, so that it can call again.
function refusal(error: unknown): Fields {
  if (error instanceof ArgumentError) {
    return textResult(error.message, true);
  }

  throw error;
}

function checkArguments(given: unknown): Fields {
  if (!isFields(given)) {
    throw new RpcError('The arguments are not an object.', -32602);
  }

  return given;
}

// A client that asks for a version that the server does not speak gets the latest one, and leaves if it cannot.
function agreeOn(requested: unknown): string {
  return versions.find((version) => version === requested) ?? versions[0];
}

function failed(id: unknown, error: unknown): Fields {
  if (!(error instanceof RpcError)) {
    throw error;
  }

  return { jsonrpc: '2.0', id, error: { code: error.code, message: error.message } };
}

/**
 * A server of the Model Context Protocol, over the tools of a toolbox. It keeps no session: each message stands alone,
 * so any instance of an API answers it.
 */
export class McpServer<Context> {
  readonly #tools: Toolbox<Context>;
  readonly #answerers: ReadonlyMap<string, Answerer<Context>>;

  constructor(serverInfo: ServerInfo, tools: Toolbox<Context>) {
    this.#tools = tools;
    this.#answerers = new Map<string, Answerer<Context>>([
      [
        'initialize',
        ({ protocolVersion }) => ({
          protocolVersion: agreeOn(protocolVersion),
          capabilities: { tools: {} },
          serverInfo,
        }),
      ],
      ['ping', () => ({})],
      ['tools/list', async (_params, context) => ({ tools: await tools.list(context) })],
      ['tools/call', (params, context) => this.#call(params, context)],
    ]);
  }

  /** The answer to a message, parsed but not checked; `undefined` for a notification. */
  async answer(message: unknown, context: Context): Promise<Fields | undefined> {
    try {
      const call = readCall(message);

      return call && { jsonrpc: '2.0', id: call.id, result: await this.#run(call, context) };
    } catch (error) {
      return failed(idOf(message), error);
    }
  }

  #run({ method, params }: Call, context: Context): Fields | Promise<Fields> {
    const answerer = this.#answerers.get(method);

    if (answerer === undefined) {
      throw new RpcError(`The server has no method ${method}.`, -32601);
    }

    return answerer(params, context);
  }

  async #call({ name, arguments: given = {} }: Fields, context: Context): Promise<Fields> {
    const result = this.#tools.call(String(name), checkArguments(given), context);

    if (result === undefined) {
      throw new RpcError('The server has no such tool.', -32602);
    }

    return await result.catch(refusal);
  }
}
