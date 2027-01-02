const WRITTEN = /^([1-9]\d{0,4}) (\w+)$/;

const KILOBYTE = 2 ** 10;
const BYTES = new Map([
  ["KB", KILOBYTE],
  ["MB", KILOBYTE ** 2],
]);

const MINUTE = 60;
const SECONDS = new Map([
  ["second", 1],
  ["seconds", 1],
  ["minute", MINUTE],
  ["minutes", MINUTE],
]);

/** `5 MB`, or nothing when the text is not a size. */
export function bytesIn(size: string): number | undefined {
  return amountIn(size, BYTES);
}

/** `30 seconds`, or nothing when the text is not a duration. */
export function secondsIn(duration: string): number | undefined {
  return amountIn(duration, SECONDS);
}

function amountIn(
  written: string,
  units: ReadonlyMap<string, number>,
): number | undefined {
  const [, count = "", unit = ""] = WRITTEN.exec(written) ?? [];
  const amount = units.get(unit);

  return amount === undefined ? undefined : Number(count) * amount;
}
