import { Problem } from '../problem/index.ts';

/** How the API answers an error that names no HTTP: a status from 400 to 499, and what names the problem (RFC 9457). */
export interface ProblemType {
  readonly status: number;
  /** The URI that names the problem, such as `https://example.com/problems/order-closed`. */
  readonly type?: string;
  /** What the problem is, in a few words: the reason phrase of the status by default. */
  readonly title?: string;
}

/** A class of errors, with its status or its problem: `[OrderNotFound, 404]`. */
export type ProblemRule = readonly [error: abstract new (...given: never[]) => Error, problem: number | ProblemType];

/** The problems that a project gives to the errors of its domains, which import nothing of Orbel. */
export class Problems {
  // By the prototype of the class, that its errors inherit from.
  readonly #types = new Map<unknown, ProblemType>();

  add(rules: readonly ProblemRule[]): void {
    rules.forEach(this.#addOne.bind(this));
  }

  #addOne([error, problem]: ProblemRule): void {
    const type = typeof problem === 'number' ? { status: problem } : problem;

    if (!/^4\d\d$/.test(String(type.status))) {
      throw new RangeError(`${error.name} is answered with a status from 400 to 499, not ${String(type.status)}.`);
    }

    if (this.#types.has(error.prototype)) {
      throw new TypeError(`${error.name} is declared twice: app.problems gives one answer to each error.`);
    }

    this.#types.set(error.prototype, type);
  }

  /** The problem that the client reads, of the class of the error or of its nearest parent; else the error itself. */
  of(error: unknown): unknown {
    return error instanceof Error ? this.#problemOf(error) : error;
  }

  #problemOf(error: Error): Error {
    const type = this.#typeOf(Object.getPrototypeOf(error));

    return type ? new Problem(type.status, error.message, { ...type, cause: error }) : error;
  }

  #typeOf(prototype: unknown): ProblemType | undefined {
    return prototype === null
      ? undefined
      : (this.#types.get(prototype) ?? this.#typeOf(Object.getPrototypeOf(prototype)));
  }
}
