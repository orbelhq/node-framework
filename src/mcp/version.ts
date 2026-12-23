import { type Call, type Fields, isFields, RpcError } from './message.ts';

// The version whose requests each carry their own version, in the `_meta` of their parameters.
const current = '2026-07-28';
// The versions of the clients that agree on theirs with `initialize`.
const handshakes: readonly [string, ...string[]] = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

/** The versions of the protocol that the server speaks, the latest one first. */
export const versions: readonly string[] = [current, ...handshakes];

/** The version that answers `initialize`: the one asked for, or the latest one that has this handshake. */
export function agreeOn(requested: unknown): string {
  return handshakes.find((version) => version === requested) ?? handshakes[0];
}

function metaOf({ params }: Call, name: string): unknown {
  const { _meta: meta }: Fields = params;

  return isFields(meta) ? meta[`io.modelcontextprotocol/${name}`] : undefined;
}

function missing(name: string): RpcError {
  return new RpcError(`_meta must hold io.modelcontextprotocol/${name}.`, -32602, { status: 400 });
}

function checkSupported(requested: unknown): void {
  if (!versions.includes(String(requested))) {
    throw new RpcError('Unsupported protocol version', -32022, {
      status: 400,
      details: { supported: versions, requested },
    });
  }
}

/** Checks what a request says of itself. One of an older version says nothing, once `initialize` answered it. */
export function checkMeta(call: Call): void {
  const requested = metaOf(call, 'protocolVersion');

  if (requested === undefined && call.method !== 'server/discover') {
    return;
  }

  checkField(call, 'protocolVersion');
  checkSupported(requested);
  checkField(call, 'clientCapabilities');
}

function checkField(call: Call, name: string): void {
  if (metaOf(call, name) === undefined) {
    throw missing(name);
  }
}

// `=?base64?` and `?=` stand around the text that a header cannot hold as it is.
function decode(header: string): string {
  const [, encoded] = /^=\?base64\?(.*)\?=$/.exec(header) ?? [];

  return encoded === undefined ? header : Buffer.from(encoded, 'base64').toString();
}

function checkHeader(headers: Headers, name: string, expected: unknown): void {
  const sent = headers.get(name);

  if (sent === null || decode(sent) !== expected) {
    throw new RpcError(`${name} is missing or does not match the body.`, -32020, { status: 400 });
  }
}

// A client of an older version repeats in a header the version that it agreed on, if it sends one.
function checkHandshakeClient(headers: Headers): void {
  const version = headers.get('MCP-Protocol-Version') ?? handshakes[0];

  checkSupported(version);

  if (version === current) {
    throw missing('protocolVersion');
  }
}

/** Checks that the headers of a request say what its body does: a proxy may have trusted them. */
export function checkHeaders(call: Call, headers: Headers): void {
  const requested = metaOf(call, 'protocolVersion');

  if (requested === undefined) {
    checkHandshakeClient(headers);
    return;
  }

  checkHeader(headers, 'MCP-Protocol-Version', requested);
  checkSupported(requested);
  checkHeader(headers, 'Mcp-Method', call.method);

  if (call.method === 'tools/call') {
    checkHeader(headers, 'Mcp-Name', call.params['name']);
  }
}
