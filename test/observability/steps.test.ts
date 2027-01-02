import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { Steps } from "../../src/observability/steps.ts";

/** A clock that only the test moves. */
function startSteps(): {
  readonly steps: Steps<"read" | "write">;
  readonly pass: (milliseconds: number) => void;
} {
  let now = 0n;
  mock.method(process.hrtime, "bigint", () => now);

  return {
    steps: new Steps<"read" | "write">("read"),
    pass: (milliseconds): void => {
      now += BigInt(milliseconds * 1e6);
    },
  };
}

test("a step that comes back adds up its times", () => {
  const { steps, pass } = startSteps();
  pass(3);
  steps.enter("write");
  pass(5);
  steps.enter("read");
  pass(4);
  steps.end();

  assert.deepEqual(steps.fields(), {
    "step.read_ms": 7,
    "step.write_ms": 5,
  });
  assert.equal(steps.milliseconds(), 12);
});

test("nothing counts after the end", () => {
  const { steps, pass } = startSteps();
  pass(3);
  steps.end();
  pass(100);
  steps.enter("write");
  pass(100);
  steps.end();

  assert.deepEqual(steps.fields(), { "step.read_ms": 3 });
});

test("only 500 milliseconds or more show their steps", () => {
  const fast = startSteps();
  fast.pass(499);
  fast.steps.end();
  assert.deepEqual(fast.steps.slowFields(), {});

  const slow = startSteps();
  slow.pass(500);
  slow.steps.end();
  assert.deepEqual(slow.steps.slowFields(), { "step.read_ms": 500 });
});
