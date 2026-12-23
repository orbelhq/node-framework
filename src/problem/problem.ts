import { STATUS_CODES } from 'node:http';

// The reason phrases of RFC 9110 that node:http still writes as an older RFC did.
const titles: Readonly<Record<number, string>> = { 413: 'Content Too Large', 422: 'Unprocessable Content' };

function titleOf(status: number): string {
  return titles[status] ?? STATUS_CODES[status] ?? 'Error';
}

/** What a problem adds to its status and detail. */
export interface ProblemOptions {
  /** The URI that names the problem, such as `https://example.com/problems/order-closed` (RFC 9457 §3.1.1). */
  readonly type?: string | undefined;
  /** What the problem is, in a few words: the reason phrase of the status by default. */
  readonly title?: string | undefined;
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

  constructor(status: number, detail = '', options: ProblemOptions = {}) {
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
    const { type = 'about:blank', title = titleOf(status), extensions } = this.#options;

    return { ...extensions, type, title, status, detail: message || undefined };
  }
}
