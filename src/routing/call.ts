import type { Caller } from "../application/caller.ts";
import { pageRequest } from "../application/page-request.ts";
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
  run(caller: Caller, ...received: never): Promise<unknown>;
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
  const input = read.received.find(isInput);

  return {
    ids: read.received.filter((type) => type !== input),
    input,
    answer: read.answer,
    run: (caller, received) =>
      Reflect.apply(Reflect.get(queries, name), queries, [caller, ...received]),
  };
}

function isInput(type: FieldType): boolean {
  return (
    type === pageRequest || (!isClass(type) && type.form.kind === "object")
  );
}
