import {
  AggregateRoot,
  boolean,
  Conflict,
  Entity,
  Invalid,
  identifier,
  integer,
  list,
  Missing,
  optional,
  text,
  time,
  ValueObject,
  type ValueOf,
} from "../../../src/domain/index.ts";

export const invoiceId = identifier("InvoiceId");
export type InvoiceId = ValueOf<typeof invoiceId>;

export const installmentId = identifier("InstallmentId");
export type InstallmentId = ValueOf<typeof installmentId>;

export class Money extends ValueObject({
  amount: integer(),
  currency: text(),
}) {
  constructor(values: { amount: number; currency: string }) {
    super(values);

    if (this.amount < 0) {
      throw new InvalidMoney();
    }
  }

  plus(other: Money): Money {
    return new Money({ ...this, amount: this.amount + other.amount });
  }
}

export class Installment extends Entity({
  id: installmentId,
  due: Money,
  paidAt: optional(time()),
}) {
  pay(now: Temporal.Instant): Installment {
    if (this.paidAt !== null) {
      throw new InstallmentAlreadyPaid();
    }

    return new Installment({ ...this, paidAt: now });
  }
}

export interface InvoicePaid {
  readonly type: "InvoicePaid";
  readonly invoiceId: InvoiceId;
}

export class Invoice extends AggregateRoot({
  id: invoiceId,
  installments: list(Installment),
  isPaid: boolean(),
})<InvoicePaid> {
  static issue(id: InvoiceId, installments: readonly Installment[]): Invoice {
    return new Invoice({ id, installments, isPaid: false });
  }

  payInstallment(id: InstallmentId, now: Temporal.Instant): void {
    const place = this.installments.findIndex((one) => one.id === id);
    const found = this.installments[place];

    if (found === undefined) {
      throw new InstallmentNotFound("This installment does not exist.");
    }

    const installments = this.installments.with(place, found.pay(now));
    const isPaid = installments.every((one) => one.paidAt !== null);
    this.change({ installments, isPaid });

    if (isPaid) {
      this.record({ type: "InvoicePaid", invoiceId: this.id });
    }
  }
}

export class InvalidMoney extends Invalid {
  constructor() {
    super("An amount is 0 or more.");
  }
}

export class InstallmentAlreadyPaid extends Conflict {
  constructor() {
    super("This installment is already paid.");
  }
}

export class InstallmentNotFound extends Missing {}
