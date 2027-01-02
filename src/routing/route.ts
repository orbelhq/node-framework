import type { Conditions } from "./endpoint.ts";
import { bytesIn, secondsIn } from "./quantity.ts";

const LARGEST_BODY = 50 * 2 ** 20;
const LONGEST_SECONDS = 300;
/** A token of RFC 9110, section 5.6.2. */
const HEADER_NAME = /^[\w!#$%&'*+.^`|~-]+$/;
const LARGEST_PAGE = 1000;

/** What a project says after an address. */
export class Route {
  readonly #path: string;
  readonly #conditions: Conditions;

  constructor(path: string, conditions: Conditions) {
    this.#path = path;
    this.#conditions = conditions;
  }

  /** Anybody can call it, without signing in. */
  public(): this {
    this.#conditions.access = "public";

    return this;
  }

  /** `maxBody("5 MB")`: 50 MB at most. */
  maxBody(size: string): this {
    const bytes = bytesIn(size);

    if (bytes === undefined || bytes > LARGEST_BODY) {
      throw this.#refusal(
        'write maxBody() as "5 MB" or "500 KB", 50 MB at most.',
      );
    }

    this.#conditions.maxBytes = bytes;

    return this;
  }

  /** `timeout("2 minutes")`: 5 minutes at most. */
  timeout(duration: string): this {
    const seconds = secondsIn(duration);

    if (seconds === undefined || seconds > LONGEST_SECONDS) {
      throw this.#refusal(
        'write timeout() as "40 seconds" or "2 minutes", 5 minutes at most.',
      );
    }

    this.#conditions.seconds = seconds;

    return this;
  }

  maxPageSize(items: number): this {
    if (!Number.isInteger(items) || items < 1 || items > LARGEST_PAGE) {
      throw this.#refusal("maxPageSize() accepts 1 to 1000 items.");
    }

    this.#conditions.maxPage = items;

    return this;
  }

  /** `header("X-Shop", "shop")`: this field of the input comes from it. */
  header(name: string, field: string): this {
    if (!HEADER_NAME.test(name)) {
      throw this.#refusal(`"${name}" is not the name of a header.`);
    }

    this.#conditions.headers.set(field, name);

    return this;
  }

  /** `etag("version")`: the header `ETag` repeats this field of the view. */
  etag(field: string): this {
    this.#conditions.etag = field;

    return this;
  }

  #refusal(correction: string): WrongRoute {
    return new WrongRoute(this.#path, correction);
  }
}

/** A mistake of the project, found at the start. */
export class WrongRoute extends Error {
  constructor(address: string, correction: string, options?: ErrorOptions) {
    super(`${address}: ${correction}`, options);
  }
}
