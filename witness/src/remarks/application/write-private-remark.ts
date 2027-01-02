import type { Caller, Log } from "@orbelhq/node-framework";
import { type Remark, remarkInput } from "./remark-input.ts";

const FIELDS = [
  "user.password",
  "client_secret",
  "resetToken",
  "Authorization",
  "session.cookie",
  "credential",
  "api_key",
  "private_key",
  "EMAIL",
  "customer.phone",
  "customerPhone",
  "iban",
  "card_number",
  "pin",
  "otp",
  "shipping.id",
  "diagnosis",
];

export class WritePrivateRemark {
  readonly input = remarkInput;
  readonly #log: Log;

  constructor(log: Log) {
    this.#log = log;
  }

  async run(_caller: Caller, remark: Remark): Promise<void> {
    const fields = FIELDS.map((name) => [name, remark.text] as const);
    this.#log.info(
      "remark.private",
      "Remark written",
      Object.fromEntries(fields),
    );
  }
}
