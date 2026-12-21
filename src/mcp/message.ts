/** The revision without a handshake: each request names its version and repeats its method in the headers. */
const current = '2026-07-28';

/** The revisions that start with `initialize`, the latest one first. */
export const handshakes: readonly [string, ...string[]] = ['2025-11-25', '2025-06-18'];

/** Every revision of the protocol that the server speaks. */
export const versions: readonly string[] = [current, ...handshakes];

const versionKey = 'io.modelcontextprotocol/protocolVersion';
const capabilitiesKey = 'io.modelcontextprotocol/clientCapabilities';

/** A JSON object, its fields not checked yet. */
export type Fields = Readonly<Record<string, unknown>>;

/** The error of a JSON-RPC message: its code, and the status of the response that carries it. */
export class RpcError extends Error {
  readonly init: { readonly code: number; readonly status: number; readonly more?: Fields };

  constructor(message: string, init: RpcError['init']) {
    super(message);
    this.init = init;
  }
}

/** A request of a client, which waits for a result. */
export interface Call {
  readonly id: string | number;
  readonly method: string;
  readonly params: Fields;
  /** Whether it comes without a handshake. */
  readonly standalone: boolean;
}

/** Whether a value is a JSON object. */
export function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fieldsOf(value: unknown): Fields {
  return isFields(value) ? value : {};
}

function isId(id: unknown): id is string | number {
  return typeof id === 'string' || Number.isSafeInteger(id);
}

/** The id that an answer repeats: `null` when the message has none that can be read. */
export function idOf(message: unknown): string | number | null {
  const { id } = fieldsOf(message);

  return isId(id) ? id : null;
}

function unreadable(): RpcError {
  return new RpcError('Send one JSON-RPC 2.0 request or notification.', { code: -32600, status: 400 });
}

function unsupported(requested: unknown): RpcError {
  const more = { data: { supported: versions, requested } };

  return new RpcError('The server does not speak this version of the protocol.', { code: -32022, status: 400, more });
}

// The headers repeat the message, so that a proxy routes it without reading the body: both must agree.
function checkMirrors(headers: Headers, { method, params }: Pick<Call, 'method' | 'params'>, version: unknown): void {
  const mirrors = { 'MCP-Protocol-Version': version, 'Mcp-Method': method };
  const named = method === 'tools/call' ? { ...mirrors, 'Mcp-Name': params['name'] } : mirrors;
  const wrong = Object.entries(named).find(([name, value]) => headers.get(name) !== value);

  if (wrong !== undefined) {
    throw new RpcError(`The header ${wrong[0]} does not repeat the message.`, { code: -32020, status: 400 });
  }
}

function isComplete(meta: Fields): boolean {
  return typeof meta[versionKey] === 'string' && isFields(meta[capabilitiesKey]);
}

function checkStandalone(headers: Headers, message: Pick<Call, 'method' | 'params'>, meta: Fields): void {
  const version = meta[versionKey];

  if (!isComplete(meta)) {
    const text = `params._meta must hold ${versionKey} and ${capabilitiesKey}.`;

    throw new RpcError(text, { code: -32602, status: 400 });
  }

  checkMirrors(headers, message, version);

  if (version !== current) {
    throw unsupported(version);
  }
}

// After its handshake, a client names the version in a header; before it, in the message only.
function checkHandshake(headers: Headers): void {
  const version = headers.get('MCP-Protocol-Version');

  if (version !== null && !handshakes.includes(version)) {
    throw unsupported(version);
  }
}

// A request names its version in the body or in the header: one of them is enough to hold it to the current rules.
function isStandalone(headers: Headers, meta: Fields): boolean {
  return versionKey in meta || headers.get('MCP-Protocol-Version') === current;
}

function checkVersion(headers: Headers, message: Pick<Call, 'method' | 'params'>, meta: Fields | undefined): void {
  if (meta) {
    checkStandalone(headers, message, meta);
  } else {
    checkHandshake(headers);
  }
}

function toCall(headers: Headers, id: unknown, message: Pick<Call, 'method' | 'params'>): Call {
  if (!isId(id)) {
    throw unreadable();
  }

  const meta = fieldsOf(message.params['_meta']);
  const standalone = isStandalone(headers, meta);

  checkVersion(headers, message, standalone ? meta : undefined);

  return { ...message, id, standalone };
}

function isMessage(message: Fields): message is Fields & { readonly method: string } {
  return message['jsonrpc'] === '2.0' && typeof message['method'] === 'string';
}

/** The request of a message, or `undefined` for a notification. Throws an `RpcError` for anything else. */
export function readCall(headers: Headers, message: unknown): Call | undefined {
  const fields = fieldsOf(message);

  if (!isMessage(fields)) {
    throw unreadable();
  }

  const { method } = fields;
  const { id, params }: Fields = fields;

  return id === undefined ? undefined : toCall(headers, id, { method, params: fieldsOf(params) });
}
