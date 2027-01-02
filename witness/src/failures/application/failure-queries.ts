import { type QueriesOf, queries, read, view } from "@orbelhq/node-framework";
import { integer, type ValueOf } from "@orbelhq/node-framework/domain";

const unwritableView = view({ size: integer() });

export const failureQueries = queries({
  getUnwritableAnswer: read(unwritableView),
});

export type UnwritableView = ValueOf<typeof unwritableView>;
export type FailureQueries = QueriesOf<typeof failureQueries>;
