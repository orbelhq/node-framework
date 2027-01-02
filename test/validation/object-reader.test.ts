import assert from "node:assert/strict";
import { test } from "node:test";
import { Decimal, list } from "../../src/domain/index.ts";
import { FieldPath } from "../../src/validation/faults.ts";
import { input } from "../../src/validation/input.ts";
import { Schema } from "../../src/validation/schema.ts";
import {
  Discount,
  Period,
  PhoneNumber,
  parsed,
  planVisitInput,
  received,
} from "./visits.ts";

const LEAST =
  '"startsAt":"2027-01-05T10:00:00+01:00","phones":["+33612345678"]';
const plan = new Schema().input(planVisitInput);

function sent(json: string): readonly [unknown, readonly string[]] {
  return received(plan, parsed(json));
}

const FILLED = {
  startsAt: Temporal.Instant.from("2027-01-05T09:00:00Z"),
  phones: [new PhoneNumber({ digits: "+33612345678" })],
  customerId: "7",
  note: "Zoé",
  guests: 3,
  isUrgent: true,
  kind: "sale",
  price: new Decimal("1.25"),
  discount: new Discount({ percentage: "20" }),
  period: new Period({ firstHour: 9, lastHour: 10 }),
  broken: null,
};

test("fills the input with typed values", () => {
  const [input, faults] = sent(
    `{${LEAST},"customerId":"7","note":"Zoé","guests":3,"isUrgent":true,
    "kind":"sale","price":"1.250","discount":"20",
    "period":{"firstHour":9,"lastHour":10}}`,
  );

  assert.deepEqual(faults, []);
  assert.deepEqual(input, FILLED);
});

test("gives the start of a field that is missing, or null", () => {
  const [input] = sent(`{${LEAST}}`);

  assert.deepEqual(input, {
    startsAt: Temporal.Instant.from("2027-01-05T09:00:00Z"),
    phones: [new PhoneNumber({ digits: "+33612345678" })],
    customerId: null,
    note: null,
    guests: 1,
    isUrgent: false,
    kind: null,
    price: null,
    discount: null,
    period: null,
    broken: null,
  });
  assert.ok(Object.isFrozen(input));
});

test("names every wrong field at once, with the sentence of the project", () => {
  const path = FieldPath.root();
  plan.read(parsed('{"phones":["+1","06"],"note":"","color":"red"}'), path);

  assert.deepEqual(path.faults, [
    { field: "startsAt", code: "required", message: "is required" },
    {
      field: "phones.1",
      code: "phone_number_invalid",
      message: "A phone number starts with + and the country code.",
    },
    {
      field: "note",
      code: "wrong_length",
      message: "must have 1 to 20 characters",
      limits: { min: 1, max: 20 },
    },
    { field: "color", code: "unknown_field", message: "is not known" },
  ]);
});

for (const [name, [field, expected]] of Object.entries({
  null: ['"note":null', "note wrong_type"],
  "a number for a text": ['"note":1', "note wrong_type"],
  "a zero byte": ['"note":"a\\u0000b"', "note wrong_format"],
  "one character too many": [`"note":"${"é".repeat(21)}"`, "note wrong_length"],
  "a text for a number": ['"guests":"3"', "guests wrong_type"],
  "a number with a point": ['"guests":3.0', "guests wrong_type"],
  "a number that does not fit": ['"guests":1e99', "guests wrong_type"],
  "a number below": ['"guests":0', "guests out_of_range"],
  "a number above": ['"guests":51', "guests out_of_range"],
  "a text for a boolean": ['"isUrgent":"true"', "isUrgent wrong_type"],
  "an unknown choice": ['"kind":"gift"', "kind unknown_choice"],
  "null for a choice": ['"kind":null', "kind wrong_type"],
  "a choice in capitals": ['"kind":"Rent"', "kind unknown_choice"],
  "a name in capitals": ['"Note":"a"', "Note unknown_field"],
  "a list for an object": ['"period":[]', "period wrong_type"],
  "a number for a decimal": ['"price":1', "price wrong_type"],
  "a comma in a decimal": ['"price":"1,25"', "price invalid_decimal"],
  "a text that the project reads as a number": [
    '"discount":"ten"',
    "discount invalid_decimal",
  ],
  "an object for a value with one field": [
    '"discount":{"percentage":"20"}',
    "discount wrong_type",
  ],
  "a field missing in an object": [
    '"period":{"firstHour":9}',
    "period.lastHour required",
  ],
  "an unknown field in an object": [
    '"period":{"firstHour":9,"lastHour":10,"0":1}',
    "period.0 unknown_field",
  ],
  "what the project refuses in an object": [
    '"period":{"firstHour":9,"lastHour":9}',
    "period period_empty",
  ],
})) {
  test(`refuses ${name}`, () => {
    const [input, faults] = sent(`{${LEAST},${field}}`);

    assert.deepEqual([input, faults], [undefined, [expected]]);
  });
}

test("accepts both ends of a limit", () => {
  const ends = [
    '"guests":1',
    '"guests":50',
    '"note":"é"',
    `"note":"${"👋".repeat(20)}"`,
  ];

  assert.deepEqual(
    ends.flatMap((field) => sent(`{${LEAST},${field}}`)[1]),
    [],
  );
});

for (const [phones, code] of [
  ['{"0":"+33612345678"}', "wrong_type"],
  ["[]", "wrong_length"],
  ['["+1","+2","+3","+4"]', "wrong_length"],
]) {
  test(`refuses ${phones} as a list of 1 to 3 phones`, () => {
    const body = `{"startsAt":"2027-01-05T09:00:00Z","phones":${phones}}`;

    assert.deepEqual(sent(body)[1], [`phones ${code}`]);
  });
}

test("names a hundred fields at most", () => {
  const fields = Array.from({ length: 150 }, (_, number) => `"f${number}":1`);

  assert.equal(sent(`{${LEAST},${fields}}`)[1].length, 100);
});

test("refuses what is after the hundredth wrong field", () => {
  const phones = new Array<string>(101).fill('"06"');
  const many = new Schema().input(input({ phones: list(PhoneNumber) }));
  const [value, faults] = received(many, parsed(`{"phones":[${phones}]}`));

  assert.deepEqual([value, faults.length], [undefined, 100]);
});

test("never hides a mistake of the project as a refusal", () => {
  assert.throws(() => sent(`{${LEAST},"broken":1}`), {
    message: "A mistake of the project.",
  });
});
