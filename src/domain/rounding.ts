/** The words of JavaScript, in `Intl.NumberFormat` and `Temporal`. */
export type RoundingMode = keyof typeof ROUNDINGS;

/** An exact quotient that lies between two whole numbers. */
interface Between {
  readonly towardsZero: bigint;
  readonly isNegative: boolean;
  /** Below 0 before the middle, 0 on it, above 0 after it. */
  readonly pastMiddle: bigint;
}

/** Says when the result is the whole number that is further from zero. */
const ROUNDINGS = {
  ceil: ({ isNegative }: Between): boolean => !isNegative,
  floor: ({ isNegative }: Between): boolean => isNegative,
  expand: (): boolean => true,
  trunc: (): boolean => false,
  halfCeil: ({ pastMiddle, isNegative }: Between): boolean =>
    isNegative ? pastMiddle > 0n : pastMiddle >= 0n,
  halfFloor: ({ pastMiddle, isNegative }: Between): boolean =>
    isNegative ? pastMiddle >= 0n : pastMiddle > 0n,
  halfExpand: ({ pastMiddle }: Between): boolean => pastMiddle >= 0n,
  halfTrunc: ({ pastMiddle }: Between): boolean => pastMiddle > 0n,
  halfEven: ({ pastMiddle, towardsZero }: Between): boolean =>
    pastMiddle > 0n || (pastMiddle === 0n && towardsZero % 2n !== 0n),
} as const;

/** Rounds once, from the exact quotient: no digit is lost on the way. */
export function roundedQuotient(
  dividend: bigint,
  divisor: bigint,
  rounding: RoundingMode,
): bigint {
  const towardsZero = dividend / divisor;
  const rest = dividend % divisor;

  if (rest === 0n) {
    return towardsZero;
  }

  const isNegative = dividend < 0n !== divisor < 0n;
  const pastMiddle = absolute(rest) * 2n - absolute(divisor);
  const awayFromZero = towardsZero + (isNegative ? -1n : 1n);

  return ROUNDINGS[rounding]({ towardsZero, isNegative, pastMiddle })
    ? awayFromZero
    : towardsZero;
}

function absolute(value: bigint): bigint {
  return value < 0n ? -value : value;
}
