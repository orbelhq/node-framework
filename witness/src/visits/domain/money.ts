import { integer, text, ValueObject } from "@orbelhq/node-framework/domain";

export class Money extends ValueObject({
  amount: integer(),
  currency: text(3, 3),
}) {}
