import { type ParameterKind, parsePath, type Segment } from './path.ts';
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

// A text never holds a path once decoded: `..%2F..%2Fetc` matches no route.
function isText(part: string): boolean {
  return /^[^/\\\p{Cc}]+$/u.test(part) && !/^\.\.?$/.test(part);
}

// An integer has one writing: `007` is not `7`. One beyond those that JavaScript holds exactly matches no route.
function isInteger(part: string): boolean {
  return /^(0|[1-9]\d*)$/.test(part) && Number.isSafeInteger(Number(part));
}

function isUuid(part: string): boolean {
  return /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(part);
}

const accepts = { text: isText, int: isInteger, uuid: isUuid };

/** A place in the tree: the segments that may follow, and the endpoints that end there. */
class Branch<T> {
  readonly fixed = new Map<string, Branch<T>>();
  readonly endpoints = new Map<string, Endpoint<T>>();
  #parameter: { readonly segment: Segment & { readonly kind: ParameterKind }; readonly next: Branch<T> } | undefined;

  grow({ kind, text }: Segment): Branch<T> {
    return kind === 'fixed' ? this.#growFixed(text) : this.#growParameter({ kind, text });
  }

  /** The branches that a segment of a request leads to, a fixed one first. */
  follow(part: string): readonly Branch<T>[] {
    const { segment, next } = this.#parameter ?? {};
    const taken = segment && accepts[segment.kind](part) ? next : undefined;

    return [this.fixed.get(part), taken].filter((branch) => branch !== undefined);
  }

  #growFixed(text: string): Branch<T> {
    const next = this.fixed.get(text) ?? new Branch<T>();

    this.fixed.set(text, next);

    return next;
  }

  // Of two parameters at one place, one would never be reached, or by surprise.
  #growParameter(segment: Segment & { readonly kind: ParameterKind }): Branch<T> {
    const { segment: held, next } = (this.#parameter ??= { segment, next: new Branch<T>() });

    if (held.kind !== segment.kind || held.text !== segment.text) {
      throw new TypeError(
        `The parameter ${segment.text} (${segment.kind}) is ${held.text} (${held.kind}) in another path.`,
      );
    }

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

// The branches reached stay in their order of preference: a fixed segment, then a parameter.
function follow<T>(reached: readonly Branch<T>[], part: string): readonly Branch<T>[] {
  return reached.flatMap((branch) => branch.follow(part));
}

/** The value of each parameter of the route: a number for an `int`, a text otherwise. */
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
 * The routes by path. A fixed segment wins over a parameter, whatever the order of declaration. A search reads one
 * segment at a time: its cost does not grow with the number of routes, except those that share the start of the path
 * under both a fixed segment and a parameter.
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
      .map(({ kind, text }, index) => ({ name: text, index, integer: kind === 'int', fixed: kind === 'fixed' }))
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
