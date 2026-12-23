import { checkKey } from '../idempotency/index.ts';
import { type AnyContext, type Exchange, type Input, PageOutput, type Route } from '../routing/index.ts';
import { BodyReader, QueryReader, readPage } from './input.ts';
import { readPrecondition } from './precondition.ts';

/** Makes the context of a route from each request, as its contract describes its input. */
export class ContextReader {
  readonly #route: Route;
  readonly #query: QueryReader | undefined;
  readonly #body: BodyReader | undefined;

  constructor(route: Route) {
    const { contract } = route;

    this.#route = route;
    this.#query = contract.query && new QueryReader(contract.query);
    this.#body = contract.body && new BodyReader(contract.body, contract.maxBody);
  }

  /** What the handler receives. Throws the problem of an input that the contract refuses. */
  async read(exchange: Exchange, params: AnyContext['params']): Promise<AnyContext> {
    const { request } = exchange;
    const session = await this.#route.contract.session?.authenticate(request);
    const precondition = readPrecondition(this.#route, request);

    checkKey(this.#route, request);

    return {
      ...exchange,
      params,
      session,
      ...(precondition && { precondition }),
      ...(await this.#readInput(exchange)),
    };
  }

  // One after the other: a page or a query that is refused leaves the body unread.
  async #readInput({ request, url }: Exchange): Promise<Pick<Input, 'query' | 'page' | 'body'>> {
    const page = this.#route.contract.returns instanceof PageOutput && { page: await readPage(url) };
    const query = await this.#query?.read(url);

    return { query, ...page, body: await this.#body?.read(request) };
  }
}
