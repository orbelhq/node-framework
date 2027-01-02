import { type Caller, input } from "@orbelhq/node-framework";
import { text, type ValueOf } from "@orbelhq/node-framework/domain";

const DEEPEST = 200;
const failInput = input({ text: text() });

export class Fail {
  readonly input = failInput;

  async run(_caller: Caller, given: ValueOf<typeof failInput>): Promise<void> {
    failAfter(DEEPEST, given.text);
  }
}

function failAfter(calls: number, given: string): void {
  if (calls > 1) {
    failAfter(calls - 1, given);
  }

  throw new Error("The stock is unreadable.", {
    cause: new Error("The disk is full."),
  });
}
