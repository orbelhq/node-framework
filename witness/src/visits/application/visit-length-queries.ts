import { type QueriesOf, queries, read } from "@orbelhq/node-framework";
import { visitLengthInput, visitLengthView } from "./choose-length.ts";

export const visitLengthQueries = queries({
  getLength: read(visitLengthInput, visitLengthView),
});

export type VisitLengthQueries = QueriesOf<typeof visitLengthQueries>;
