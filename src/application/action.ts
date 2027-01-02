import type { FieldType, ValueOf } from "../domain/field-type.ts";
import type { Caller } from "./caller.ts";
import type { ValuesInOrder } from "./read.ts";

/** A list without `as const` has no order, and the compiler could not check it. */
type InOrder<Ids extends readonly FieldType[]> = number extends Ids["length"]
  ? never
  : Ids;

type InputOnly<Input> = Input extends FieldType ? [input: ValueOf<Input>] : [];

/** An action of a project. It only says what it has. */
export interface Action<Ids extends readonly FieldType[], Input, Shown> {
  /** The identifiers of its address, in the order of `run`. */
  readonly ids?: InOrder<Ids>;
  readonly input?: Input;
  readonly view?: Shown;
  /** As a property: TypeScript checks the parameters of a method less strictly. */
  readonly run: (
    caller: Caller,
    ...received: [...ValuesInOrder<Ids>, ...InputOnly<Input>]
  ) => Promise<Shown extends FieldType ? ValueOf<Shown> : void>;
}
