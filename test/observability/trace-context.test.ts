import assert from "node:assert/strict";
import { test } from "node:test";
import { TraceContext } from "../../src/observability/trace-context.ts";

const TRACE = "4bf92f3577b34da6a3ce929d0e0e4736";
const SPAN = "00f067aa0ba902b7";
const NEW_TRACE = /^[0-9a-f]{32}$/;
const NEW_SPAN = /^[0-9a-f]{16}$/;

const VALID = [
  ["a caller", `00-${TRACE}-${SPAN}-01`],
  ["a later version", `01-${TRACE}-${SPAN}-01`],
  ["a later version with one more part", `cc-${TRACE}-${SPAN}-01-more`],
] as const;

for (const [name, traceparent] of VALID) {
  test(`goes on with the trace of ${name}`, () => {
    const trace = TraceContext.from(traceparent);

    assert.equal(trace.id, TRACE);
    assert.equal(trace.parent, SPAN);
    assert.match(trace.span, NEW_SPAN);
    assert.notEqual(trace.span, SPAN);
  });
}

const INVALID = [
  "",
  `00-${TRACE}-${SPAN}`,
  `00-${TRACE}-${SPAN}-01-more`,
  `00-${TRACE}-${SPAN}-01\n`,
  `00-${TRACE.toUpperCase()}-${SPAN}-01`,
  `00-${"0".repeat(32)}-${SPAN}-01`,
  `00-${TRACE}-${"0".repeat(16)}-01`,
  `ff-${TRACE}-${SPAN}-01`,
  `01-${TRACE}-${SPAN}-01.more`,
  ` 00-${TRACE}-${SPAN}-01`,
];

for (const traceparent of INVALID) {
  test(`begins a trace instead of ${JSON.stringify(traceparent)}`, () => {
    const trace = TraceContext.from(traceparent);

    assert.match(trace.id, NEW_TRACE);
    assert.notEqual(trace.id, TRACE);
    assert.equal(trace.parent, "");
  });
}

test("never records because its caller asks for it", () => {
  const trace = TraceContext.from(`00-${TRACE}-${SPAN}-01`);

  assert.equal(trace.traceparent(), `00-${TRACE}-${trace.span}-00`);
});

test("a new trace and a new span are never the same", () => {
  const [one, other] = [TraceContext.from(""), TraceContext.from("")];

  assert.notEqual(one.id, other.id);
  assert.notEqual(one.span, other.span);
});
