import { type QueriesOf, queries, read, view } from "@orbelhq/node-framework";
import {
  Invalid,
  integer,
  text,
  ValueObject,
  type ValueOf,
} from "@orbelhq/node-framework/domain";

const MOST = 60;
const pauseView = view({ seconds: integer() });

/** An address holds a text. */
export class Seconds extends ValueObject({ value: text() }) {
  constructor(given: { readonly value: string }) {
    super(given);

    if (!(this.milliseconds <= MOST * 1_000)) {
      throw new SecondsInvalid();
    }
  }

  get milliseconds(): number {
    return Number(this.value) * 1_000;
  }
}

class SecondsInvalid extends Invalid {
  constructor() {
    super("Write a number of seconds.");
  }
}

export const pauseQueries = queries({ getPause: read(Seconds, pauseView) });

export type PauseView = ValueOf<typeof pauseView>;
export type PauseQueries = QueriesOf<typeof pauseQueries>;
