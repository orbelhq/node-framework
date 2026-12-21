import { parsePath, type Segment } from './path.ts';
import type { Route } from './route.ts';

/** What tells a route from the others. */
type Address = Pick<Route, 'method' | 'path'>;

interface Parameter {
  readonly name: string;
  readonly index: number;
  readonly integer: boolean;
}

/** What answers a route, with the place of its parameters in the path. */
export interface Endpoint<T> {
  readonly target: T;
  readonly parameters: readonly Parameter[];
}

/** The endpoints of a path, by method, and the segments they matched. */
export interface Match<T> {
  readonly endpoints: ReadonlyMap<string, Endpoint<T>>;
  readonly parts: readonly string[];
}

// An id beyond the integers that JavaScript holds exactly matches no route, instead of another id.
function isInteger(part: string): boolean {
  return /^\d+$/.test(part) && Number.isSafeInteger(Number(part));
}

/** A place in the tree: the segments that may follow, and the endpoints that end there. */
class Branch<T> {
  readonly fixed = new Map<string, Branch<T>>();
  readonly endpoints = new Map<string, Endpoint<T>>();
  integer: Branch<T> | undefined;
  text: Branch<T> | undefined;

  grow({ kind, text }: Segment): Branch<T> {
    return kind === 'fixed' ? this.#growFixed(text) : (this[kind] ??= new Branch<T>());
  }

  /** The branches that a segment of a request leads to, the most precise first. */
  follow(part: string): readonly Branch<T>[] {
    const integer = isInteger(part) ? this.integer : undefined;
    const text = part === '' ? undefined : this.text;

    return [this.fixed.get(part), integer, text].filter((branch) => branch !== undefined);
  }

  #growFixed(text: string): Branch<T> {
    const next = this.fixed.get(text) ?? new Branch<T>();

    this.fixed.set(text, next);

    return next;
  }
}

function decodeParts(path: string): readonly string[] | undefined {
  try {
    return path.split('/').slice(1).map(decodeURIComponent);
  } catch {
    return undefined;
  }
}

// The branches reached stay in their order of preference: a fixed segment, an integer, a text.
function follow<T>(reached: readonly Branch<T>[], part: string): readonly Branch<T>[] {
  return reached.flatMap((branch) => branch.follow(part));
}

/** The value of each parameter of the route: a number for an id, a text otherwise. */
export function readParams(
  { parameters }: Endpoint<unknown>,
  parts: readonly string[],
): Record<string, string | number> {
  const entries = parameters.map(({ name, index, integer }) => {
    const part = parts[index] ?? '';

    return [name, integer ? Number(part) : part];
  });

  return Object.fromEntries(entries) as Record<string, string | number>;
}

/**
 * The routes by path. A fixed segment wins over an integer, and an integer over a text, whatever the order of
 * declaration. A search reads one segment at a time: its cost does not grow with the number of routes, except those
 * that share the start of the path under both a fixed segment and a parameter.
 */
export class RouteTree<T> {
  readonly #root = new Branch<T>();

  /** Adds what answers a route. Throws when another one already answers the same method and paths. */
  add({ method, path }: Address, target: T): void {
    const segments = parsePath(path);
    const { endpoints } = segments.reduce((branch, segment) => branch.grow(segment), this.#root);

    if (endpoints.has(method)) {
      throw new TypeError(`${method} ${path} is declared twice.`);
    }

    const parameters = segments
      .map(({ kind, text }, index) => ({ name: text, index, integer: kind === 'integer', fixed: kind === 'fixed' }))
      .filter(({ fixed }) => !fixed);

    endpoints.set(method, { target, parameters });
  }

  /** The endpoints of the path of a URL, still percent-encoded; `undefined` for a path that no route has. */
  match(path: string): Match<T> | undefined {
    const parts = decodeParts(path);

    if (parts === undefined) {
      return undefined;
    }

    const reached = parts.reduce<readonly Branch<T>[]>(follow, [this.#root]);
    const branch = reached.find(({ endpoints }) => endpoints.size > 0);

    return branch && { endpoints: branch.endpoints, parts };
  }
}
