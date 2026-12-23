import { type AnyContext, type Exchange, type Input, type Output, PageOutput, type Route } from '../routing/index.ts';
import { checkTag, entityTag } from './etag.ts';
import { BodyReader, QueryReader, readPage } from './input.ts';
import { envelope } from './reply.ts';

// The tag of a row is the one that a GET of it sent, so it is written the same way.
function preconditionOf({ headers }: Request): AnyContext['precondition'] {
  return <T>(output: Output<T>) =>
    (stored: T) => {
      checkTag(headers, entityTag(envelope(output, stored)));
    };
}

/** Makes the context of a route from each request, as its contract describes its input. */
export class ContextReader {
  readonly #contract: Route['contract'];
  readonly #query: QueryReader | undefined;
  readonly #body: BodyReader | undefined;

  constructor({ contract }: Route) {
    this.#contract = contract;
    this.#query = contract.query && new QueryReader(contract.query);
    this.#body = contract.body && new BodyReader(contract.body, contract.maxBody);
  }

  /** What the handler receives. Throws the problem of an input that the contract refuses. */
  async read(exchange: Exchange, params: AnyContext['params']): Promise<AnyContext> {
    const { request } = exchange;
    const session = await this.#contract.session?.authenticate(request);

    return {
      ...exchange,
      params,
      session,
      ...(await this.#readInput(exchange)),
      precondition: preconditionOf(request),
    };
  }

  // One after the other: a query that is refused leaves the body unread.
  async #readInput({ request, url }: Exchange): Promise<Pick<Input, 'query' | 'page' | 'body'>> {
    const query = await this.#query?.read(url);
    const page = this.#contract.returns instanceof PageOutput && { page: await readPage(url) };

    return { query, ...page, body: await this.#body?.read(request) };
  }
}
