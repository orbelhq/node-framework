import { once } from "node:events";
import type { ServerResponse } from "node:http";

/** Node.js only says when a whole piece left. */
const BYTES_OF_A_PIECE = 16 * 1_024;
const MILLISECONDS_WITHOUT_A_BYTE = 30_000;
const MILLISECONDS_IN_ALL = 300_000;

/** Why an answer did not arrive whole. */
type CutReason = "client_disconnected" | "send_timeout" | "server_shutdown";

class SendTimeout extends Error {}

/** The connection carries it, so a caller that left before keeps its own. */
export class ServerShutdown extends Error {}

/** The bytes of one answer, on their way to who asked. */
export class Sending {
  readonly #to: ServerResponse;
  #left: Buffer;
  #silence: NodeJS.Timeout | undefined;

  constructor(content: string, to: ServerResponse) {
    this.#left = Buffer.from(content);
    this.#to = to;
  }

  get size(): number {
    return this.#left.length;
  }

  /** @returns an empty text when the whole answer left */
  async run(): Promise<CutReason | ""> {
    const to = this.#to;
    await this.#waitForSocket();

    if (!to.closed) {
      await this.#send();
    }

    if (to.writableFinished) {
      return "";
    }

    // Each answer that waited behind this one is cut with it.
    return cutReasonOf(to.req.socket.errored);
  }

  /** Behind another answer of the same connection, it has none yet. */
  async #waitForSocket(): Promise<void> {
    const to = this.#to;

    if (!to.closed && to.socket === null) {
      await Promise.race([once(to, "socket"), once(to, "close")]);
    }
  }

  async #send(): Promise<void> {
    const closed = once(this.#to, "close");
    const limit = setTimeout(() => this.#cut(), MILLISECONDS_IN_ALL);
    this.#sendPiece();
    await closed;
    clearTimeout(limit);
    clearTimeout(this.#silence);
  }

  #sendPiece(): void {
    const piece = this.#left.subarray(0, BYTES_OF_A_PIECE);
    this.#left = this.#left.subarray(BYTES_OF_A_PIECE);
    clearTimeout(this.#silence);
    this.#silence = setTimeout(() => this.#cut(), MILLISECONDS_WITHOUT_A_BYTE);

    if (this.#left.length === 0) {
      this.#to.end(piece);

      return;
    }

    this.#to.write(piece, (error) => {
      if (!error) {
        this.#sendPiece();
      }
    });
  }

  #cut(): void {
    this.#to.req.socket.destroy(new SendTimeout());
  }
}

function cutReasonOf(error: Error | null): CutReason {
  if (error instanceof SendTimeout) {
    return "send_timeout";
  }

  return error instanceof ServerShutdown
    ? "server_shutdown"
    : "client_disconnected";
}
