import type { Config } from '../config/index.ts';
import { type Answer, checkHeaders, McpServer, type Toolbox, unreadable } from '../mcp/index.ts';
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

/** The server of the tools of an API. */
export function mcpServer({ name, version }: Config, tools: Toolbox<Exchange>): McpServer<Exchange> {
  return new McpServer({ name, version }, tools, (call, { request }) => {
    checkHeaders(call, request.headers);
  });
}

// A client of the protocol reads its own errors, and not a problem document.
function refuseUnreadable(error: unknown): Answer {
  if (error instanceof Problem && error.status === 400) {
    return unreadable;
  }

  throw error;
}

/** Answers a message of the Model Context Protocol. A page of another site is refused, whatever `cors` allows. */
export async function answerMcp(server: McpServer<Exchange>, exchange: Exchange): Promise<Response> {
  checkSender(exchange);

  const answer = await readJson(exchange.request).then((message) => server.answer(message, exchange), refuseUnreadable);

  return answer
    ? jsonResponse(JSON.stringify(answer.message), { status: answer.status })
    : new Response(null, { status: 202 });
}
