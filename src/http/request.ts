import type { IncomingMessage } from "node:http";
import { tooLarge, unfinishedBody } from "./refusals.ts";

/** P5: after that, nobody waits for the rest. */
const MILLISECONDS_TO_RECEIVE = 15_000;

/** RFC 9112, section 3.2.2: a proxy can send the whole address. */
const ORIGIN = /^https?:\/\/[^/?]*/i;

/** What a caller sent, before its body is read. */
export class Request {
  readonly method: string;
  readonly path: string;
  readonly query: string;
  /** The IP address of the machine that calls. */
  readonly address: string;
  /** By name in small letters. */
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly #message: IncomingMessage;

  constructor(message: IncomingMessage, address: string) {
    const url = (message.url ?? "").replace(ORIGIN, "");
    const end = url.indexOf("?");

    this.method = message.method ?? "";
    this.path = end === -1 ? url : url.slice(0, end);
    this.query = end === -1 ? "" : url.slice(end + 1);
    this.address = address;
    this.headers = textsIn(message.headers);
    this.#message = message;
  }

  /** Empty when it is not there. */
  header(name: string): string {
    return this.headers[name] ?? "";
  }

  /** Nothing is read when the caller announces too much. */
  async receive(maxBytes: number): Promise<Uint8Array> {
    if (Number(this.header("content-length")) > maxBytes) {
      throw tooLarge();
    }

    const limit = setTimeout(
      () => this.#message.destroy(),
      MILLISECONDS_TO_RECEIVE,
    );

    try {
      return await this.#pieces(maxBytes);
    } finally {
      clearTimeout(limit);
      // The connection serves the next request once the rest is gone.
      this.#message.resume();
    }
  }

  async #pieces(maxBytes: number): Promise<Uint8Array> {
    const pieces: Uint8Array[] = [];
    let size = 0;

    for await (const piece of this.#received()) {
      size += piece.length;

      if (size > maxBytes) {
        throw tooLarge();
      }

      pieces.push(piece);
    }

    return Buffer.concat(pieces, size);
  }

  /** Node.js closes the connection of a body that nobody reads to its end. */
  async *#received(): AsyncGenerator<Buffer> {
    try {
      yield* this.#message.iterator({ destroyOnReturn: false });
    } catch (cause) {
      throw unfinishedBody(cause);
    }
  }
}

/** Only `set-cookie`, that a caller never sends, can be a list. */
function textsIn(
  headers: IncomingMessage["headers"],
): Readonly<Record<string, string | undefined>> {
  return Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [name, value?.toString()]),
  );
}
