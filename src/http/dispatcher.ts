import { Problem } from '../problem/index.ts';
import { bodyOf, type Exchange, type Match, readParams, type Route, RouteTree } from '../routing/index.ts';
import type { Link } from './chain.ts';
import { largestJson, limitBody } from './body.ts';
import { largestForm } from './form.ts';
import { answerUnrouted } from './reply.ts';
import type { RoutedExchange } from './runner.ts';
import { barePath, versionedPath } from './version.ts';

/** A route, with its middlewares around it. */
interface Endpoint {
  readonly route: Route;
  /** The media type of its body. */
  readonly accepts: string | undefined;
  /** The most bytes of its body, whether its contract reads it or its handler does. */
  readonly largest: number;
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
    const accepts = bodyOf(route)?.type;
    const largest = route.contract.maxBody ?? (accepts === 'multipart/form-data' ? largestForm : largestJson);

    this.#tree.add(route, { route, accepts, largest, link });
  }

  /**
   * Limits the body of a request to the bytes of its route, or of JSON on a path that no route has. It comes before the
   * middlewares, as one of them may read the body.
   */
  limit(exchange: Exchange): Exchange {
    const { request, url } = exchange;

    if (request.body === null) {
      return exchange;
    }

    const largest = this.#find(request, url, request.method)?.largest ?? largestJson;

    return { ...exchange, request: limitBody(request, largest) };
  }

  /** Gives the request to its route. Throws a `404` for a path that nothing answers. */
  answer(exchange: Exchange): Response | Promise<Response> {
    const { request, url } = exchange;
    const match = this.#tree.match(versionedPath(request, url));

    return match === undefined ? this.#answerMissing(exchange) : this.#route(exchange, match);
  }

  /** The route that reads what is at a URL, in the version that the request asks for. */
  findRead(request: Request, url: URL): Route | undefined {
    return this.#find(request, url, 'GET')?.route;
  }

  #find(request: Request, url: URL, method: string): Endpoint | undefined {
    return this.#tree.match(versionedPath(request, url))?.endpoints.get(method)?.target;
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
