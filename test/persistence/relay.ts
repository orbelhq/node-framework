import { once } from "node:events";
import {
  type AddressInfo,
  connect,
  createServer,
  type Server,
  type Socket,
} from "node:net";
import type { TestContext } from "node:test";

/** Stands between the program and a server, to play what goes wrong there. */
export class Relay {
  readonly address: string;
  readonly #sockets: Set<Socket>;
  readonly #listener: Server;

  private constructor(address: string, listener: Server, sockets: Set<Socket>) {
    this.#listener = listener;
    this.address = address;
    this.#sockets = sockets;
  }

  static async before(context: TestContext, address: string): Promise<Relay> {
    const { port, hostname } = new URL(address);
    const sockets = new Set<Socket>();
    const listener = createServer((caller) => {
      const server = connect(Number(port), hostname);
      sockets.add(server);
      caller.pipe(server).pipe(caller);
      caller.on("close", () => server.destroy());
      server.on("close", () => caller.destroy());
      caller.on("error", () => undefined);
      server.on("error", () => undefined);
    });
    listener.listen(0, "127.0.0.1");
    await once(listener, "listening");
    context.after(() => listener.close());

    return new Relay(
      address.replace(`:${port}`, `:${portOf(listener.address())}`),
      listener,
      sockets,
    );
  }

  /** Those who connect later have their answers. */
  freeze(): void {
    for (const socket of this.#sockets) {
      socket.unpipe();
    }
  }

  refuseNewOnes(): void {
    this.#listener.close();
  }

  cut(): void {
    for (const socket of this.#sockets) {
      socket.destroy();
    }
  }
}

function portOf(address: AddressInfo | string | null): number {
  return typeof address === "object" && address !== null ? address.port : 0;
}
