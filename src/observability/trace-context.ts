import { randomBytes } from "node:crypto";

/** Version 00 stops after the flags. A later one can add parts, which are ignored. */
const TRACEPARENT =
  /^(?:00(?=.{53}$)|(?!00|ff)[0-9a-f]{2})-(?!0{32})([0-9a-f]{32})-(?!0{16})([0-9a-f]{16})-[0-9a-f]{2}(?:$|-)/;

/** Only the server decides to record, whatever its caller asks. */
const NOT_RECORDED = "00";

/** https://www.w3.org/TR/trace-context/ */
export class TraceContext {
  readonly id: string;
  readonly span: string;
  /** The span that caused this one, empty when nothing did. */
  readonly parent: string;

  private constructor(id: string, parent: string) {
    this.id = id;
    this.span = randomBytes(8).toString("hex");
    this.parent = parent;
  }

  static from(traceparent: string): TraceContext {
    const [, id, parent = ""] = TRACEPARENT.exec(traceparent) ?? [];

    return new TraceContext(id ?? randomBytes(16).toString("hex"), parent);
  }

  /** What an outgoing call, an event or a task carries. */
  traceparent(): string {
    return `00-${this.id}-${this.span}-${NOT_RECORDED}`;
  }
}
