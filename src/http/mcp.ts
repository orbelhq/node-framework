import { type McpServer, versions } from '../mcp/index.ts';
import { Problem } from '../problem/index.ts';
import type { Exchange } from '../routing/index.ts';
import { readJson } from './body.ts';
import { jsonResponse } from './reply.ts';

function isForeign(origin: string | null, { host }: URL): boolean {
  return origin !== null && (!URL.canParse(origin) || new URL(origin).host !== host);
}

function checkSender({ request, url }: Exchange): void {
  if (request.method !== 'POST') {
    throw new Problem(405, 'Send each message of the protocol with POST.', { headers: { Allow: 'POST' } });
  }

  if (isForeign(request.headers.get('Origin'), url)) {
    throw new Problem(403, 'A page of another site cannot call the tools.');
  }
}

// A client names the version that it agreed on; an older one names none.
function checkVersion({ headers }: Request): void {
  const version = headers.get('MCP-Protocol-Version');

  if (version !== null && !versions.includes(version)) {
    throw new Problem(400, `The server speaks the versions ${versions.join(', ')} of the protocol.`);
  }
}

/** Answers a message of the Model Context Protocol. A page of another site is refused, whatever `cors` allows. */
export async function answerMcp(server: McpServer<Exchange>, exchange: Exchange): Promise<Response> {
  checkSender(exchange);
  checkVersion(exchange.request);

  const answer = await server.answer(await readJson(exchange.request), exchange);

  return answer ? jsonResponse(JSON.stringify(answer), { status: 200 }) : new Response(null, { status: 202 });
}
