import type { McpServer } from '../mcp/index.ts';
import { Problem } from '../problem/index.ts';
import type { Exchange } from '../routing/index.ts';
import { readJson } from './body.ts';
import { jsonResponse } from './reply.ts';

function isForeign(origin: string | null, { host }: URL): boolean {
  return origin !== null && (!URL.canParse(origin) || new URL(origin).host !== host);
}

function check({ request, url }: Exchange): void {
  if (request.method !== 'POST') {
    throw new Problem(405, 'Send each message of the protocol with POST.', { headers: { Allow: 'POST' } });
  }

  if (isForeign(request.headers.get('Origin'), url)) {
    throw new Problem(403, 'A page of another site cannot call the tools.');
  }
}

/** Answers a message of the Model Context Protocol. A page of another site is refused, whatever `cors` allows. */
export async function answerMcp(server: McpServer, exchange: Exchange): Promise<Response> {
  check(exchange);

  const { status, message } = await server.answer(exchange, await readJson(exchange.request));

  return message ? jsonResponse(JSON.stringify(message), { status }) : new Response(null, { status });
}
