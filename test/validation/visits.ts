import { pageRequest } from "../../src/application/page-request.ts";
import {
  boolean,
  Decimal,
  decimal,
  example,
  Invalid,
  identifier,
  integer,
  list,
  oneOf,
  optional,
  text,
  time,
  ValueObject,
  type ValueOf,
} from "../../src/domain/index.ts";
import { readJsonObject } from "../../src/http/json-body.ts";
import { FieldPath } from "../../src/validation/faults.ts";
import { input } from "../../src/validation/input.ts";
import type { JsonObject } from "../../src/validation/json-value.ts";
import type { ObjectReader } from "../../src/validation/object-reader.ts";

class PhoneNumberInvalid extends Invalid {
  constructor() {
    super("A phone number starts with + and the country code.");
  }
}

class PeriodEmpty extends Invalid {
  constructor() {
    super("A visit ends after it begins.");
  }
}

export class PhoneNumber extends ValueObject({ digits: text() }) {
  constructor(values: { digits: string }) {
    super(values);

    if (!values.digits.startsWith("+")) {
      throw new PhoneNumberInvalid();
    }
  }
}

export class Period extends ValueObject({
  firstHour: integer(0, 23),
  lastHour: integer(0, 23),
}) {
  constructor(values: { firstHour: number; lastHour: number }) {
    super(values);

    if (values.lastHour <= values.firstHour) {
      throw new PeriodEmpty();
    }
  }
}

/** The caller writes a percentage, in a text that only the project reads. */
export class Discount extends ValueObject({ percentage: text() }) {
  constructor({ percentage }: { percentage: string }) {
    super({ percentage: new Decimal(percentage).value });
  }
}

export class Broken extends ValueObject({ size: integer() }) {
  constructor(values: { size: number }) {
    super(values);
    throw new TypeError("A mistake of the project.");
  }
}

export const planVisitInput = input({
  startsAt: time(),
  phones: list(PhoneNumber, 1, 3),
  customerId: optional(identifier("Customer")),
  note: optional(text(1, 20)),
  guests: optional(integer(1, 50), 1),
  isUrgent: optional(boolean(), false),
  kind: example(optional(oneOf(["rent", "sale"])), "sale"),
  price: optional(decimal()),
  discount: optional(Discount),
  period: optional(Period),
  broken: optional(Broken),
});

export type PlanVisitInput = ValueOf<typeof planVisitInput>;

export const listVisitsInput = input({
  kind: optional(oneOf(["rent", "sale"])),
  page: pageRequest,
});

export function parsed(json: string): JsonObject {
  return readJsonObject(new TextEncoder().encode(json), 2 ** 20);
}

/** What the action receives, then each fault as `field code`. */
export function received(
  reader: ObjectReader,
  sent: JsonObject,
): readonly [unknown, readonly string[]] {
  const path = FieldPath.root();
  const value = reader.read(sent, path);

  return [value, path.faults.map(({ field, code }) => `${field} ${code}`)];
}
