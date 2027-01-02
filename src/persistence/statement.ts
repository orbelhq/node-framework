import { type ColumnValue, columnValue } from "./values.ts";

const TEXT = String.raw`'[^']*(?:''[^']*)*'|"[^"]*"|--[^\n]*|\/\*[\s\S]*?\*\/`;
/** `??` is the operator `?` of PostgreSQL. */
const SKIPPED = String.raw`(?<skipped>${TEXT}|\?\?)`;
const NOT_IN = String.raw`\bNOT\s+(?:\(?\s*[\w.]+\s+)?IN\s*\(\s*`;
const PLACE = new RegExp(
  String.raw`${SKIPPED}|(?<!ARRAY)\[(?<before>[^[\]?]*)\?(?<after>[^[\]?]*)\]|(?<not>${NOT_IN})?\?`,
  "gi",
);
const WRONG_PART = new RegExp(
  String.raw`${SKIPPED}|(?<wrong>\[\s*(?:AND|OR|WHERE)\b)`,
  "gi",
);
const ENDS_WITH_NOT_IN = new RegExp(`${NOT_IN}$`, "i");
const SIGN = new RegExp(`(?<text>${TEXT})|\\?(?<operator>\\?)|\\?`, "g");

type Part = Readonly<Record<string, string | undefined>>;

/** A fixed text of SQL, and its values. */
export class Statement {
  readonly sql: string;
  readonly values: readonly ColumnValue[];

  /**
   * A part between brackets is only there when its value is not null:
   * `[AND status = ?]`. A list takes the place of one `?`: `id IN (?)`.
   */
  constructor(sql: string, given: readonly unknown[] = []) {
    const places = new Places(sql, given);
    this.sql = sql.replaceAll(PLACE, (found, ...groups) =>
      places.write(found, groups.at(-1)),
    );
    this.values = places.values();

    for (const { groups } of this.sql.matchAll(WRONG_PART)) {
      if (groups?.wrong !== undefined) {
        throw new WrongStatement(
          `A part between brackets holds one ?, and no other bracket: "${sql}".`,
        );
      }
    }
  }

  /** PostgreSQL names its places `$1` and `$2`. */
  withNumberedPlaces(): string {
    let count = 0;

    return this.sql.replaceAll(SIGN, (found, text, operator) => {
      if (found === "?") {
        count += 1;

        return `$${count}`;
      }

      return text ?? operator;
    });
  }
}

/** Puts the values in the places of one text. */
class Places {
  readonly #sql: string;
  readonly #given: readonly unknown[];
  readonly #values: ColumnValue[] = [];
  #used = 0;

  constructor(sql: string, given: readonly unknown[]) {
    this.#sql = sql;
    this.#given = given;
  }

  write(found: string, { skipped, before, after, not = "" }: Part): string {
    if (skipped !== undefined) {
      return found;
    }

    const value = this.#next();

    if (before === undefined || after === undefined) {
      return this.#places(not, value);
    }

    return value === null || value === undefined
      ? ""
      : `${this.#places(before, value)}${after}`;
  }

  values(): readonly ColumnValue[] {
    if (this.#used !== this.#given.length) {
      throw this.#wrongCount();
    }

    return this.#values;
  }

  #next(): unknown {
    if (this.#used === this.#given.length) {
      throw this.#wrongCount();
    }

    this.#used += 1;

    return this.#given[this.#used - 1];
  }

  #places(before: string, value: unknown): string {
    if (!Array.isArray(value)) {
      this.#values.push(columnValue(value));

      return `${before}?`;
    }

    if (value.some((one) => one === null || one === undefined)) {
      throw new WrongStatement(
        "A list of values holds null, and nothing is equal to null in SQL.",
      );
    }

    if (value.length > 0) {
      this.#values.push(...value.map(columnValue));

      return `${before}${value.map(() => "?").join(", ")}`;
    }

    // Nothing is outside of a list that holds NULL, so no line would be found.
    if (ENDS_WITH_NOT_IN.test(before)) {
      throw new WrongStatement(
        "NOT IN has an empty list. Put this part between brackets, and give null instead.",
      );
    }

    return `${before}NULL`;
  }

  #wrongCount(): WrongStatement {
    return new WrongStatement(`Give one value for each ? of "${this.#sql}".`);
  }
}

/** A mistake of the code, never the answer to a caller. */
class WrongStatement extends TypeError {}
