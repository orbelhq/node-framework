/** A JSON object, its fields not checked yet. */
export type Fields = Readonly<Record<string, unknown>>;

/** What an error of the protocol tells besides its message: the status of its response, and more for the client. */
interface RpcOptions {
  readonly status?: number;
  readonly details?: Fields;
}

/** The error of a JSON-RPC message, with its code. */
export class RpcError extends Error {
  readonly code: number;
  readonly status: number;
  readonly details: Fields | undefined;

  constructor(message: string, code: number, { status = 200, details }: RpcOptions = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

/** A request of a client, which waits for a result. */
export interface Call {
  readonly id: string | number;
  readonly method: string;
  readonly params: Fields;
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

function invalid(): RpcError {
  return new RpcError('Send one JSON-RPC 2.0 request or notification.', -32600, { status: 400 });
}

function toCall(id: unknown, method: string, params: unknown): Call {
  if (!isId(id)) {
    throw invalid();
  }

  return { id, method, params: fieldsOf(params) };
}

function isMessage(message: Fields): message is Fields & { readonly method: string } {
  return message['jsonrpc'] === '2.0' && typeof message['method'] === 'string';
}

/** The request of a message, or `undefined` for a notification. Throws an `RpcError` for anything else. */
export function readCall(message: unknown): Call | undefined {
  const fields = fieldsOf(message);

  if (!isMessage(fields)) {
    throw invalid();
  }

  const { id, params }: Fields = fields;

  return id === undefined ? undefined : toCall(id, fields.method, params);
}
