import type { Writable } from "node:stream";

const KEPT_BYTES = 262_144;
const MILLISECONDS_TO_CLOSE = 1_000;

/** Where the lines go. When nobody reads them, they are lost, and no request waits. */
export class Output {
  readonly #stream: Writable;
  readonly #queue: Buffer[] = [];
  #queuedBytes = 0;
  #unfinished = 0;
  #dropped = 0;
  #isClosed: boolean;
  #closing: Promise<void> | undefined;
  #whenFinished: () => void = () => undefined;

  constructor(stream: Writable) {
    this.#stream = stream;
    this.#isClosed = false;
    // Without a listener, Node.js stops the program when the reader leaves.
    stream.on("error", () => undefined);
  }

  get dropped(): number {
    return this.#dropped;
  }

  write(text: string): void {
    const line = Buffer.from(text);
    const kept = this.#queuedBytes + this.#stream.writableLength;

    if (this.#isClosed || kept + line.length > KEPT_BYTES) {
      this.#dropped += 1;

      return;
    }

    this.#queue.push(line);
    this.#queuedBytes += line.length;
    this.#unfinished += 1;
    this.#send();
  }

  /** The program can still be held by a pipe that nobody reads: exit after it. */
  close(): Promise<void> {
    this.#closing ??= this.#finishLines();

    return this.#closing;
  }

  async #finishLines(): Promise<void> {
    if (this.#unfinished > 0) {
      const { promise, resolve } = Promise.withResolvers<void>();
      const limit = setTimeout(resolve, MILLISECONDS_TO_CLOSE);

      this.#whenFinished = resolve;
      await promise;
      clearTimeout(limit);
    }

    this.#isClosed = true;
    this.#dropped += this.#unfinished;
    this.#unfinished = 0;
  }

  /** One line for each write, or the lines of two programs would mix in a pipe. */
  #send(): void {
    while (this.#stream.writableLength === 0) {
      const line = this.#queue.shift();

      if (line === undefined) {
        return;
      }

      this.#queuedBytes -= line.length;
      this.#stream.write(line, (error) => this.#finish(error));
    }
  }

  #finish(error: Error | null | undefined): void {
    if (this.#isClosed) {
      return;
    }

    this.#unfinished -= 1;
    this.#dropped += error ? 1 : 0;
    this.#send();

    if (this.#unfinished === 0) {
      this.#whenFinished();
    }
  }
}
