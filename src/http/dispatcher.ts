import { Problem } from '../problem/index.ts';
import { bodyOf, type Exchange, type Match, readParams, type Route, RouteTree } from '../routing/index.ts';
import type { Link } from './chain.ts';
import { answerUnrouted } from './reply.ts';
import type { RoutedExchange } from './runner.ts';
import { barePath, versionedPath } from './version.ts';

/** A route, with its middlewares around it. */
interface Endpoint {
  readonly route: Route;
  /** The media type of its body. */
  readonly accepts: string | undefined;
  readonly link: Link<RoutedExchange>;
}

/** Finds the route of each request, and answers a path or a method that no route has. */
export class Dispatcher {
  readonly #tree = new RouteTree<Endpoint>();
  readonly #entryPoints: ReadonlyMap<string, unknown>;

  /** Knows the paths of the entry points of the framework: another method there is a `405`, not a `404`. */
  constructor(entryPoints: ReadonlyMap<string, unknown>) {
    this.#entryPoints = entryPoints;
  }

  /** Adds a route, and the link that answers its requests. */
  add(route: Route, link: Link<RoutedExchange>): void {
    this.#tree.add(route, { route, accepts: bodyOf(route)?.type, link });
  }

  /** Gives the request to its route. Throws a `404` for a path that nothing answers. */
  answer(exchange: Exchange): Response | Promise<Response> {
    const { request, url } = exchange;
    const match = this.#tree.match(versionedPath(request, url));

    return match === undefined ? this.#answerMissing(exchange) : this.#route(exchange, match);
  }

  /** The route that reads what is at a URL, in the version that the request asks for. */
  findRead(request: Request, url: URL): Route | undefined {
    return this.#tree.match(versionedPath(request, url))?.endpoints.get('GET')?.target.route;
  }

  // An entry point answers a GET alone, unless a route of the project takes another method of its path.
  #answerMissing({ request, url }: Exchange): Response {
    if (this.#entryPoints.has(barePath(url))) {
      return answerUnrouted(request.method, ['GET']);
    }

    throw new Problem(404, `No route matches ${JSON.stringify(url.pathname)}.`);
  }

  #route(exchange: Exchange, { endpoints, parts }: Match<Endpoint>): Response | Promise<Response> {
    const { method } = exchange.request;
    const endpoint = endpoints.get(method === 'HEAD' ? 'GET' : method);

    return endpoint
      ? endpoint.target.link.answer({ ...exchange, params: readParams(endpoint, parts) })
      : answerUnrouted(method, [...endpoints.keys()], endpoints.get('PATCH')?.target.accepts);
  }
}
