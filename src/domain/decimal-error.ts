/** A text that is not a number, or a result that is too long. */
export class InvalidDecimal extends Error {
  constructor(
    sentence = "A number is written as 12 or 1.5, with a point before its decimals.",
  ) {
    super(sentence);
  }
}

/** A mistake of the code, never the answer to a caller. */
export class WrongCalculation extends Error {}
