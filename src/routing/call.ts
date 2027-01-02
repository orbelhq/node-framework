import type { Caller } from "../application/caller.ts";
import type { Answer, NamedRead, Read } from "../application/read.ts";
import type { AnyView } from "../application/view.ts";
import { type FieldType, isClass } from "../domain/field-type.ts";

/** The action or the read that answers, whatever its types. */
export interface Call {
  /** What its address gives. */
  readonly ids: readonly FieldType[];
  readonly input: FieldType | undefined;
  readonly answer: Answer | undefined;
  readonly run: (
    caller: Caller,
    received: readonly unknown[],
  ) => Promise<unknown>;
}

interface AnyAction {
  readonly ids?: readonly FieldType[];
  readonly input?: FieldType | undefined;
  readonly view?: AnyView | undefined;
  readonly run: (caller: Caller, ...received: never) => Promise<unknown>;
}

export function callOfAction(action: AnyAction): Call {
  return {
    ids: action.ids ?? [],
    input: action.input,
    answer: action.view,
    run: (caller, received) =>
      Reflect.apply(action.run, action, [caller, ...received]),
  };
}

export function callOfRead(
  { name, read }: NamedRead<string, Read>,
  queries: object,
): Call {
  const last = read.received.at(-1);
  const input = last !== undefined && isInput(last) ? last : undefined;

  return {
    ids: input === undefined ? read.received : read.received.slice(0, -1),
    input,
    answer: read.answer,
    run: (caller, received) =>
      Reflect.apply(Reflect.get(queries, name), queries, [caller, ...received]),
  };
}

export function isInput(type: FieldType): boolean {
  return !isClass(type) && type.form.kind === "object";
}
