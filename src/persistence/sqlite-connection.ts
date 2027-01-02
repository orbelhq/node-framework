import type { DatabaseSync } from "node:sqlite";
import type { Answer, Connection } from "./connection.ts";
import type { Statement } from "./statement.ts";
import type { ColumnValue } from "./values.ts";

export class SqliteConnection implements Connection {
  readonly #database: DatabaseSync;

  constructor(database: DatabaseSync) {
    this.#database = database;
  }

  get isOpen(): boolean {
    return this.#database.isOpen;
  }

  async run(sql: string): Promise<void> {
    this.#database.exec(sql);
  }

  async query({ sql, values }: Statement): Promise<Answer> {
    const prepared = this.#database.prepare(sql);
    const given = values.map(withoutBoolean);

    if (prepared.columns().length === 0) {
      const { changes } = prepared.run(...given);

      return { rows: [], count: Number(changes) };
    }

    const rows = prepared.all(...given);

    return { rows, count: rows.length };
  }

  close(): void {
    this.#database.close();
  }
}

/** SQLite keeps true and false as 1 and 0. */
function withoutBoolean(value: ColumnValue): string | bigint | null {
  return typeof value === "boolean" ? BigInt(value) : value;
}
