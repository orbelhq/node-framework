import { randomUUIDv7 } from "node:crypto";
import { type Field, WrongFieldValue } from "./field-type.ts";

declare const named: unique symbol;

/** A text that the compiler never takes for the identifier of something else. */
export type Identifier<Name extends string> = string & {
  readonly [named]: Name;
};

export interface IdentifierType<Name extends string>
  extends Field<Identifier<Name>> {
  /** It begins with the time. Two of the same millisecond have no order. */
  readonly new: () => Identifier<Name>;
  readonly of: (value: string) => Identifier<Name>;
}

export function identifier<const Name extends string>(
  name: Name,
): IdentifierType<Name> {
  const accepts = (value: unknown): value is Identifier<Name> =>
    typeof value === "string";

  const of = (value: string): Identifier<Name> => {
    if (!accepts(value)) {
      throw new WrongFieldValue(name);
    }

    return value;
  };

  return {
    form: { kind: "identifier", name },
    accepts,
    of,
    new: () => of(randomUUIDv7()),
  };
}
