const WORD_START = /(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/g;

/** A refusal of the business. It knows nothing of HTTP. */
abstract class DomainError extends Error {
  constructor(sentence: string) {
    super(sentence);
  }

  /** What a caller receives: `OrderAlreadyShipped` is `order_already_shipped`. */
  get code(): string {
    return this.constructor.name.replaceAll(WORD_START, "_").toLowerCase();
  }
}

/** The value is wrong by itself, such as a negative weight. */
export abstract class Invalid extends DomainError {}

/** The present state forbids it, such as returning a book twice. */
export abstract class Conflict extends DomainError {}

/** What the action needs does not exist, such as an unknown country. */
export abstract class Missing extends DomainError {}
