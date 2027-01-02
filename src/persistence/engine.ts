import type { Connection } from "./connection.ts";
import type { Refusal } from "./database-error.ts";
import type { Isolation } from "./isolation.ts";

/** What changes from one database to another. */
export interface Engine {
  readonly name: "sqlite" | "mysql" | "postgresql";
  /** It only writes in a transaction that begins to write (D2). */
  open(): Promise<Connection>;
  begin(connection: Connection, isolation: Isolation): Promise<void>;
  commit(connection: Connection): Promise<void>;
  /** A read that is alone. */
  read<Result>(
    connection: Connection,
    work: () => Promise<Result>,
  ): Promise<Result>;
  /** Empty when the core can trust this database (D8, D11). */
  unsafeReason(connection: Connection): Promise<string>;
  /** What the error of the driver means. */
  refusalOf(error: unknown, connection?: Connection): Promise<Refusal>;
}
