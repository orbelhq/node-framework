import assert from "node:assert/strict";
import { test } from "node:test";
import { Settings, WrongSetting } from "../../src/config/settings.ts";

function withSetting(name: string, value: string): Settings {
  return new Settings(Object.fromEntries([[name, value]]));
}

test("gives the text of a setting", () => {
  const settings = withSetting("RECEIPT_URL", "https://receipts.example");

  assert.equal(settings.text("RECEIPT_URL"), "https://receipts.example");
});

for (const [name, settings] of Object.entries({
  absent: new Settings({}),
  empty: withSetting("RECEIPT_URL", ""),
})) {
  test(`names the setting that is ${name}`, () => {
    assert.throws(
      () => settings.text("RECEIPT_URL"),
      new WrongSetting(
        "RECEIPT_URL is missing. This project asks for it: give it in an environment variable.",
      ),
    );
  });
}

test("knows no setting that nobody gave, such as a word of JavaScript", () => {
  assert.throws(() => new Settings({}).text("toString"), WrongSetting);
});

for (const [given, number] of [
  ["0", 0],
  ["-5", -5],
  ["9007199254740991", Number.MAX_SAFE_INTEGER],
] as const) {
  test(`gives the whole number ${given}`, () => {
    assert.equal(withSetting("OFFSET", given).integer("OFFSET"), number);
  });
}

for (const given of [
  " 3",
  "3\n",
  "+3",
  "03",
  "-0",
  "3.0",
  "1.5",
  "1e3",
  "0x10",
  "three",
  "9007199254740992",
]) {
  test(`refuses ${JSON.stringify(given)} as a whole number`, () => {
    assert.throws(
      () => withSetting("OFFSET", given).integer("OFFSET"),
      new WrongSetting("OFFSET is wrong. Write a whole number, in digits."),
    );
  });
}

test("accepts both limits of a whole number", () => {
  const settings = new Settings(
    Object.fromEntries([
      ["LEAST", "1"],
      ["MOST", "5"],
    ]),
  );

  assert.deepEqual(
    ["LEAST", "MOST"].map((name) => settings.integer(name, { min: 1, max: 5 })),
    [1, 5],
  );
});

for (const [given, limits, accepted] of [
  ["0", { min: 1, max: 5 }, "from 1 to 5"],
  ["6", { min: 1, max: 5 }, "from 1 to 5"],
  ["0", { min: 1 }, "1 or more"],
  ["0", { max: -1 }, "-1 or less"],
] as const) {
  test(`says that ${given} is not ${accepted}`, () => {
    assert.throws(
      () => withSetting("TRIES", given).integer("TRIES", limits),
      new WrongSetting(
        `TRIES is wrong. Write a whole number, ${accepted}, in digits.`,
      ),
    );
  });
}

test("gives a yes or a no", () => {
  const settings = new Settings(
    Object.fromEntries([
      ["SANDBOX", "true"],
      ["LIVE", "false"],
    ]),
  );

  assert.deepEqual(
    [settings.boolean("SANDBOX"), settings.boolean("LIVE")],
    [true, false],
  );
});

for (const given of ["1", "0", "yes", "TRUE"]) {
  test(`refuses ${given} as a yes or a no`, () => {
    assert.throws(
      () => withSetting("SANDBOX", given).boolean("SANDBOX"),
      new WrongSetting("SANDBOX is wrong. Write true or false."),
    );
  });
}

test("gives one of the words that the project knows", () => {
  const settings = withSetting("PAYMENT_GATEWAY", "stripe");
  const word: "stripe" | "simulated" = settings.oneOf("PAYMENT_GATEWAY", [
    "stripe",
    "simulated",
  ]);

  assert.equal(word, "stripe");
});

test("never shows the value that it refuses", () => {
  const settings = withSetting("PAYMENT_GATEWAY", "sk_live_secret");

  assert.throws(
    () => settings.oneOf("PAYMENT_GATEWAY", ["stripe", "simulated"]),
    new WrongSetting(
      "PAYMENT_GATEWAY is wrong. Write one of these words: stripe, simulated.",
    ),
  );
});
