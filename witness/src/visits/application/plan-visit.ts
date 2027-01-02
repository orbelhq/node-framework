import { type Caller, input, view } from "@orbelhq/node-framework";
import {
  example,
  integer,
  list,
  optional,
  text,
  time,
  type ValueOf,
} from "@orbelhq/node-framework/domain";
import { EmailAddress } from "../domain/email-address.ts";
import { PhoneNumber } from "../domain/phone-number.ts";
import { visitId } from "../domain/visit-id.ts";

const planVisitInput = input({
  startsAt: time(),
  phones: list(PhoneNumber),
  email: optional(EmailAddress),
  note: optional(example(text(1, 20), "Near the window")),
  guests: optional(integer(1, 50), 1),
});

const visitView = view({
  id: visitId,
  startsAt: time(),
  phones: list(PhoneNumber),
  email: optional(EmailAddress),
  note: optional(text()),
  guests: integer(),
});

export class PlanVisit {
  readonly input = planVisitInput;
  readonly view = visitView;

  async run(
    _caller: Caller,
    visit: ValueOf<typeof planVisitInput>,
  ): Promise<ValueOf<typeof visitView>> {
    return visitView.of({ id: visitId.new(), ...visit });
  }
}
