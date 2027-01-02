import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type Socket } from "node:net";
import { type TestContext, test } from "node:test";
import { type Connection, createConnection } from "mysql2";
import { engineAt } from "../../src/persistence/address.ts";
import type { Engine } from "../../src/persistence/engine.ts";
import { Session } from "../../src/persistence/session.ts";

const PROTOCOL_41_WITH_AUTHENTICATION = 0x00_08_82_00;
const TOO_MANY = { code: 1_040, message: "Too many connections" };
type Authenticated = (error: null, refused?: typeof TOO_MANY) => void;
const TEXT = {
  catalog: "def",
  schema: "",
  name: "version",
  orgName: "",
  table: "",
  orgTable: "",
  characterSet: 33,
  columnLength: 99,
  columnType: 253,
  flags: 0,
  decimals: 0,
};

type Answering = (connection: Connection, sql: string) => void;

interface Played {
  readonly engine: Engine;
  readonly sockets: readonly Socket[];
}

/** A server that accepts so many connections, and refuses the next ones. */
async function playedServer(
  context: TestContext,
  answer: Answering,
  places = 1,
): Promise<Played> {
  const sockets: Socket[] = [];
  const server = createServer((socket) => {
    sockets.push(socket);
    greet(socket, answer, sockets.length <= places);
  }).listen(0, "127.0.0.1");
  context.after(() => {
    server.close();

    for (const socket of sockets) {
      socket.destroy();
    }
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address !== null && typeof address === "object");
  const url = `mysql://ann:secret@127.0.0.1:${address.port}/shop`;

  return { engine: engineAt("DATABASE_URL", url, []), sockets };
}

function greet(socket: Socket, answer: Answering, isAccepted: boolean): void {
  const connection = createConnection({ stream: socket, isServer: true });
  connection.on("error", () => undefined);
  connection.on("query", (sql: string) => answer(connection, sql));
  // The driver gives a SET under this name.
  connection.on("stmt_prepare", () => connection.writeOk());
  connection.serverHandshake({
    protocolVersion: 10,
    serverVersion: "8.4.3",
    connectionId: 1,
    statusFlags: 2,
    characterSet: 33,
    capabilityFlags: PROTOCOL_41_WITH_AUTHENTICATION,
    authCallback: (_who: unknown, answered: Authenticated) =>
      answered(null, isAccepted ? undefined : TOO_MANY),
  });
}

const sayVersion =
  (version: string): Answering =>
  (connection, sql): void => {
    if (sql.includes("version()")) {
      connection.writeTextResult([{ version }], [TEXT]);
    }
  };

const answerAllButACommit: Answering = (connection, sql) => {
  if (sql.startsWith("SELECT")) {
    // The driver asks for the character set, and the core for the version.
    connection.writeTextResult([{ version: "utf8mb4" }], [TEXT]);
  } else if (sql !== "COMMIT") {
    connection.writeOk();
  }
};

test("refuses MariaDB, which speaks like MySQL", async (context) => {
  const { engine } = await playedServer(context, sayVersion("11.8.10-MariaDB"));

  await assert.rejects(engine.open(), {
    message: "This database cannot be used: MariaDB is not MySQL (D11).",
  });
});

test("leaves no connection to MySQL when it stops answering", async (context) => {
  const { engine, sockets } = await playedServer(context, sayVersion("8.4.3"));
  await assert.rejects(engine.open());
  const [socket] = sockets;
  assert.ok(socket !== undefined);

  if (!socket.closed) {
    await once(socket, "close", { signal: AbortSignal.timeout(1_000) });
  }

  assert.equal(socket.closed, true);
});

test("a commit stays unknown when MySQL refuses to end it", async (context) => {
  const { engine } = await playedServer(context, answerAllButACommit);
  const session = await Session.open(engine);
  const clock = context.mock.timers;
  clock.enable({ apis: ["setTimeout"] });
  const refused = assert.rejects(session.commit(), {
    failure: "commit unknown",
  });
  clock.tick(12_000);
  await refused;

  assert.equal(session.isOpen, false);
});
