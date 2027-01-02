import type { Caller } from "@orbelhq/node-framework";
import type { VisitLength } from "../application/choose-length.ts";
import type { VisitLengthQueries } from "../application/visit-length-queries.ts";

export class SentLengthQueries implements VisitLengthQueries {
  async getLength(_caller: Caller, length: VisitLength): Promise<VisitLength> {
    return length;
  }
}
