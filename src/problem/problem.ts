import { STATUS_CODES } from 'node:http';

// The reason phrases of RFC 9110 that node:http still writes as an older RFC did.
const titles: Readonly<Record<number, string>> = { 413: 'Content Too Large', 422: 'Unprocessable Content' };

function titleOf(status: number): string {
  return titles[status] ?? STATUS_CODES[status] ?? 'Error';
}

/** What a problem adds to its status and detail. */
export interface ProblemOptions {
  /** Members added to the document, which never replace the standard ones. */
  readonly extensions?: Readonly<Record<string, unknown>>;
  /** Headers of the response, such as `Retry-After`. */
  readonly headers?: Readonly<Record<string, string>>;
  /** The error behind the problem: logged for a status of 500 or more, never sent. */
  readonly cause?: unknown;
}

/** An error the client may read, answered as problem details (RFC 9457): `throw new Problem(409, 'Already paid.')`. */
export class Problem extends Error {
  override readonly name = 'Problem';
  readonly status: number;
  readonly #options: ProblemOptions;

  constructor(status: number, ...[detail = '', options = {}]: [detail?: string, options?: ProblemOptions]) {
    super(detail, { cause: options.cause });
    this.status = status;
    this.#options = options;
  }

  get headers(): Readonly<Record<string, string>> {
    return this.#options.headers ?? {};
  }

  /** The body of the response. */
  document(): Record<string, unknown> {
    const { status, message } = this;
    const standard = { type: 'about:blank', title: titleOf(status), status, detail: message || undefined };

    return { ...this.#options.extensions, ...standard };
  }
}
