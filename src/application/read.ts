import type { FieldType, ValueOf } from "../domain/field-type.ts";
import type { Caller } from "./caller.ts";
import type { AnyPage } from "./page.ts";
import type { AnyView } from "./view.ts";

export type Answer = AnyView | AnyPage;

/** What an answer holds: `OrderView`, or a page of them. */
type AnswerOf<Shown extends Answer> = Shown extends {
  readonly accepts: (value: unknown) => value is infer Value;
}
  ? Value
  : never;

/** What a read receives after the caller, and what it gives back. */
export interface Read<
  Received extends readonly FieldType[] = readonly FieldType[],
  Shown extends Answer = Answer,
> {
  readonly received: Received;
  readonly answer: Shown;
}

/** One read among the others, which knows its own name. */
export interface NamedRead<Name extends PropertyKey, One> {
  readonly name: Name;
  readonly read: One;
}

export type DescribedQueries<Reads> = {
  readonly [Name in keyof Reads]: NamedRead<Name, Reads[Name]>;
};

/** The reads of a domain, such as `OrderQueries`. */
export type QueriesOf<Described> = {
  readonly [Name in keyof Described]: Described[Name] extends NamedRead<
    Name,
    infer One
  >
    ? MethodOf<One>
    : never;
};

export type MethodOf<One> =
  One extends Read<infer Received, infer Shown>
    ? (
        caller: Caller,
        ...received: ValuesInOrder<Received>
      ) => Promise<AnswerOf<Shown>>
    : never;

export type ValuesInOrder<Types extends readonly FieldType[]> = {
  readonly [Position in keyof Types]: ValueOf<Types[Position]>;
};

/** What it receives, in order, then what it gives back. */
export function read<
  const Received extends readonly FieldType[],
  Shown extends Answer,
>(...words: readonly [...Received, Shown]): Read<Received, Shown>;
export function read(...words: readonly (FieldType | Answer)[]): object {
  return { received: words.slice(0, -1), answer: words.at(-1) };
}

/** What a caller can read in this domain. Each read keeps its name. */
export function queries<const Reads extends Readonly<Record<string, Read>>>(
  reads: Reads,
): DescribedQueries<Reads>;
export function queries(reads: Readonly<Record<string, Read>>): object {
  return Object.fromEntries(
    Object.entries(reads).map(([name, one]) => [name, { name, read: one }]),
  );
}
