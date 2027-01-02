import { type Caller, input, view } from "@orbelhq/node-framework";
import { integer, oneOf, type ValueOf } from "@orbelhq/node-framework/domain";

export const visitLengthInput = input({ minutes: oneOf([30, 60, 90]) });
export const visitLengthView = view({ minutes: integer() });

export type VisitLength = ValueOf<typeof visitLengthInput>;

export class ChooseLength {
  readonly input = visitLengthInput;
  readonly view = visitLengthView;

  async run(_caller: Caller, length: VisitLength): Promise<VisitLength> {
    return length;
  }
}
