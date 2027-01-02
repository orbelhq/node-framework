import { addressOf, type Endpoint } from "./endpoint.ts";
import { percentDecoded } from "./percent-encoding.ts";
import { WrongRoute } from "./route.ts";

interface Found {
  readonly endpoint: Endpoint;
  /** What the address holds, in its order. */
  readonly values: readonly string[];
}

/** Several when `/v1/orders/search` and `/v1/orders/{orderId}` both match. */
interface Place {
  readonly node: Node;
  readonly values: readonly string[];
}

/** Finds a route by the parts of its address, however many there are. */
export class RouteTree {
  readonly #root = new Node();

  constructor(endpoints: readonly Endpoint[]) {
    for (const endpoint of endpoints) {
      this.#root.add(endpoint);
    }
  }

  find(method: string, path: string): Found | undefined {
    for (const { node, values } of this.#places(path)) {
      const endpoint = node.endpoints.get(method === "HEAD" ? "GET" : method);

      if (endpoint !== undefined) {
        return { endpoint, values };
      }
    }

    return;
  }

  /** The methods that this address takes, none when nothing is there. */
  methodsAt(path: string): readonly string[] {
    const methods = this.#places(path).flatMap(({ node }) => [
      ...node.endpoints.keys(),
    ]);

    return [
      ...new Set(methods.includes("GET") ? [...methods, "HEAD"] : methods),
    ];
  }

  /** The most exact first. */
  #places(path: string): readonly Place[] {
    return this.#root.places(path.split("/").map(percentDecoded), []);
  }
}

class Node {
  readonly endpoints = new Map<string, Endpoint>();
  readonly #exact = new Map<string, Node>();
  #any: Node | undefined;

  add(endpoint: Endpoint): void {
    const node = endpoint.path
      .split("/")
      .reduce<Node>((parent, part) => parent.#next(part), this);
    const other = node.endpoints.get(endpoint.method);

    if (other !== undefined) {
      throw new WrongRoute(
        addressOf(endpoint),
        `it is the same address as ${other.path}. Keep one.`,
      );
    }

    node.endpoints.set(endpoint.method, endpoint);
  }

  places(
    parts: readonly string[],
    values: readonly string[],
  ): readonly Place[] {
    const [part, ...rest] = parts;

    if (part === undefined) {
      return this.endpoints.size === 0 ? [] : [{ node: this, values }];
    }

    const exact = this.#exact.get(part)?.places(rest, values) ?? [];
    const any = part === "" ? [] : this.#any?.places(rest, [...values, part]);

    return [...exact, ...(any ?? [])];
  }

  #next(part: string): Node {
    if (part.startsWith("{")) {
      this.#any ??= new Node();

      return this.#any;
    }

    const node = this.#exact.get(part) ?? new Node();
    this.#exact.set(part, node);

    return node;
  }
}
