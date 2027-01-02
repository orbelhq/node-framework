import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { inherits } from "node:util";
import { runInNewContext } from "node:vm";
import { exceptionFields } from "../../src/observability/exception-fields.ts";

class NoReceipt extends Error {}
class NoPrinter extends Error {}

const PLACE = /exception-fields\.test\.ts:\d+:\d+\)?$/;
const PLACE_OF_THE_CAUSE =
  /^NoPrinter .*exception-fields\.test\.ts:\d+:\d+\)?$/;
const CALLS_OF_SEVERAL = /^later .*\nasync Promise\.all \(index 0\)/;
const REFUSED = /hunter2/;

function messageOf(error: unknown): string {
  return String(exceptionFields(error)["exception.message"]);
}

function callsOf(error: unknown): string {
  return String(exceptionFields(error)["exception.stacktrace"]);
}

function chain(length: number, first: Error): Error {
  let error = first;

  for (let cause = 1; cause < length; cause += 1) {
    error = new Error(`Refused ${cause}`, { cause: error });
  }

  return error;
}

test("says the type of the error, and the whole chain of causes", () => {
  const error = new NoReceipt("No receipt", { cause: new NoPrinter("Empty") });
  const fields = exceptionFields(error);

  assert.equal(fields["exception.type"], "NoReceipt");
  assert.equal(fields["exception.message"], "No receipt < NoPrinter: Empty");
  assert.equal(fields.truncated, false);
});

test("says each error that failed together", () => {
  const causes = [new NoPrinter("Empty"), new NoReceipt("Lost")];
  const error = new AggregateError(causes, "Together", {
    cause: new Error("Late"),
  });

  assert.equal(
    messageOf(error),
    "Together < Error: Late < NoPrinter: Empty < NoReceipt: Lost",
  );
});

test("reads once an error that is its own cause", () => {
  const error = new NoReceipt("No receipt");
  error.cause = new NoPrinter("Empty", { cause: error });

  assert.equal(messageOf(error), "No receipt < NoPrinter: Empty");
});

test("says what was thrown when it is not an error, without its value", () => {
  assert.deepEqual(exceptionFields("hunter2"), {
    "exception.type": "string",
    "exception.message": "Something that is not an error was thrown.",
  });
  assert.equal(messageOf(new Error("Late", { cause: "hunter2" })), "Late");
});

for (const character of ["x", '"']) {
  test(`a long message of ${character} does not cut the first cause`, () => {
    const cause = new NoPrinter("Empty");
    const message = messageOf(new Error(character.repeat(2_000), { cause }));

    assert.ok(message.endsWith(" < NoPrinter: Empty"));
    assert.ok(JSON.stringify(message).length <= 1_026);
  });
}

test("gives the room of the short messages to the long one", () => {
  const error = chain(8, new Error("x".repeat(2_000)));

  assert.equal(messageOf(error).length, 1_024);
  assert.equal(exceptionFields(error).truncated, true);
});

test("cuts no message when the chain fits", () => {
  const long = "x".repeat(700);
  const error = new Error(long, { cause: new NoPrinter("Empty") });

  assert.equal(messageOf(error), `${long} < NoPrinter: Empty`);
});

test("keeps the first cause of a very long chain, and says what it leaves", () => {
  const error = chain(300, new NoPrinter("Empty"));
  const message = messageOf(error);

  assert.ok(message.startsWith("Refused 299 < Error: Refused 6 < "));
  assert.ok(message.endsWith(" < NoPrinter: Empty"));
  assert.equal(exceptionFields(error).truncated, true);
});

test("says where each cause is, then the calls", () => {
  const error = new NoReceipt("No receipt", { cause: new NoPrinter("Empty") });
  const [cause = "", call = ""] = callsOf(error).split("\n");

  assert.match(cause, PLACE_OF_THE_CAUSE);
  assert.match(call, PLACE);
});

test("never takes a line of the message for a call", () => {
  assert.ok(!callsOf(new Error("Lost\n    at hunter2")).includes("hunter2"));
});

test("keeps the calls when a text follows them", () => {
  const error = new NoReceipt("No receipt");
  error.stack += "\n{ code: 1 }";

  assert.match(callsOf(error).split("\n")[0] ?? "", PLACE);
});

test("accepts an error without its calls", () => {
  const error = new NoReceipt("No receipt");
  Reflect.deleteProperty(error, "stack");

  assert.equal(callsOf(error), "");
});

const Nameless = Object.defineProperty(class {}, "name", {
  value: { password: "hunter2" },
});

const HOSTILE = [
  ["a message that is nothing", { message: null }],
  ["calls that are a list", { stack: ["hunter2"] }],
  ["no class", { constructor: undefined }],
  ["a name of class that is not a text", { constructor: Nameless }],
  ["errors that are not a list", { errors: "hunter2" }],
] as const;

for (const [name, values] of HOSTILE) {
  test(`reads an error with ${name}`, () => {
    const fields = exceptionFields(Object.assign(new Error("Late"), values));

    assert.equal(fields["exception.type"], "Error");
    assert.doesNotMatch(JSON.stringify(fields), REFUSED);
  });
}

test("says that an error cannot be read, instead of failing too", () => {
  const error = new Error("Late");
  Object.defineProperty(error, "cause", {
    get(): never {
      throw new Error("hunter2");
    },
  });

  assert.deepEqual(exceptionFields(error), {
    "exception.type": "unknown",
    "exception.message": "An error that cannot be read was thrown.",
  });
});

test("reads an error of another context of Node.js", () => {
  const error: unknown = runInNewContext('new RangeError("Too far")');

  assert.equal(exceptionFields(error)["exception.type"], "RangeError");
});

test("reads only the first errors of a very long list", () => {
  const cause = new NoPrinter("Empty");
  const errors = Array.from({ length: 200_000 }, () => cause);
  errors[1_500] = new NoReceipt("Too late");

  assert.equal(
    messageOf(new AggregateError(errors, "Together")),
    "Together < NoPrinter: Empty",
  );
});

test("reads only the first causes of a chain without an end", () => {
  const error = chain(1_500, new NoPrinter("Empty"));

  assert.ok(!messageOf(error).includes("NoPrinter"));
});

test("says where it failed when several promises were awaited", async () => {
  const later = async (): Promise<never> => {
    await setImmediate();
    throw new NoPrinter("Empty");
  };
  const [outcome] = await Promise.allSettled([Promise.all([later()])]);
  assert.equal(outcome.status, "rejected");

  assert.match(callsOf(outcome.reason), CALLS_OF_SEVERAL);
});

test("reads an error of an older class", () => {
  function OldError(this: { message: string }): void {
    this.message = "Expired";
  }
  inherits(OldError, Error);
  const error = new NoReceipt("Late", {
    cause: Reflect.construct(OldError, []),
  });

  assert.equal(messageOf(error), "Late < OldError: Expired");
});

test("accepts a thrown value that refuses to be read", () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();

  assert.equal(exceptionFields(proxy)["exception.type"], "object");
});

test("keeps the calls, and no line of an older message", () => {
  const error = new Error("Refused:\n    at hunter2 (a.ts:1:1)\nagain");
  assert.match(error.stack ?? "", REFUSED);
  error.message = "Order failed".repeat(1_000);

  assert.doesNotMatch(callsOf(error), REFUSED);
  assert.match(callsOf(error).split("\n")[0] ?? "", PLACE);
});
