import { type Caller, input, view } from "@orbelhq/node-framework";
import {
  integer,
  optional,
  text,
  type ValueOf,
} from "@orbelhq/node-framework/domain";

const countNotesInput = input({
  title: text(),
  text: optional(text(0, 6_000_000)),
});
const noteCountView = view({ titleLength: integer(), textLength: integer() });

export class CountNotes {
  readonly input = countNotesInput;
  readonly view = noteCountView;

  async run(
    _caller: Caller,
    note: ValueOf<typeof countNotesInput>,
  ): Promise<ValueOf<typeof noteCountView>> {
    return {
      titleLength: Array.from(note.title).length,
      textLength: Array.from(note.text ?? "").length,
    };
  }
}
