import type { PageRequest } from '../database/index.ts';
import { type AnyContext, type Exchange, type Output, PageOutput, type Route } from '../routing/index.ts';
import { checkTag, entityTag } from './etag.ts';
import { BodyReader, QueryReader, readPage } from './input.ts';
import { envelope } from './reply.ts';

const firstPage: PageRequest = { number: 1, size: 20 };

/** Makes the context of a route from each request, as its contract describes its input. */
export class ContextReader {
  readonly #contract: Route['contract'];
  readonly #query: QueryReader | undefined;
  readonly #body: BodyReader | undefined;

  constructor({ contract }: Route) {
    this.#contract = contract;
    this.#query = contract.query && new QueryReader(contract.query);
    this.#body = contract.body && new BodyReader(contract.body);
  }

  /** What the handler receives. Throws the problem of an input that the contract refuses. */
  async read(exchange: Exchange, params: AnyContext['params']): Promise<AnyContext> {
    const { request, url } = exchange;
    const session = await this.#contract.session?.authenticate(request);

    return {
      ...exchange,
      params,
      session,
      ...(await this.#readInput(exchange)),
      location: (id) => `${url.pathname.replace(/\/$/, '')}/${encodeURIComponent(id)}`,
      checkPrecondition: <T>(output: Output<T>, current: T) => {
        checkTag(request.headers, entityTag(envelope(output, current)));
      },
    };
  }

  // One after the other: a query that is refused leaves the body unread.
  async #readInput({ request, url }: Exchange): Promise<Pick<AnyContext, 'query' | 'page' | 'body'>> {
    const query = await this.#query?.read(url);
    const page = await this.#readPage(url);

    return { query, page, body: await this.#body?.read(request) };
  }

  #readPage(url: URL): PageRequest | Promise<PageRequest> {
    return this.#contract.returns instanceof PageOutput ? readPage(url) : firstPage;
  }
}
