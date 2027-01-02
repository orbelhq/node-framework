/** Many small values take far more memory than their text. */
const VALUES_IN_A_MEGABYTE = 50_000;
const MEGABYTE = 2 ** 20;

const QUOTE = byteOf('"');
const BACKSLASH = byteOf("\\");
/** An empty object takes as much memory as one that holds a value. */
const BEFORE_A_VALUE: ReadonlySet<number | undefined> = new Set(
  [..."{[,"].map(byteOf),
);

export class TooManyValues extends Error {}

/**
 * Before anything is built, and even when the body is not JSON.
 *
 * @param maxBytes the size that the route accepts
 */
export function refuseTooManyValues(body: Uint8Array, maxBytes: number): void {
  const megabytes = Math.max(1, maxBytes / MEGABYTE);
  let left = Math.floor(megabytes * VALUES_IN_A_MEGABYTE) - 1;

  for (let position = 0; position < body.length; position += 1) {
    const byte = body[position];

    if (byte === QUOTE) {
      position = endOfText(body, position);
    } else if (BEFORE_A_VALUE.has(byte)) {
      left -= 1;
    }

    if (left < 0) {
      throw new TooManyValues();
    }
  }
}

function endOfText(body: Uint8Array, start: number): number {
  let position = start + 1;

  while (position < body.length && body[position] !== QUOTE) {
    position += body[position] === BACKSLASH ? 2 : 1;
  }

  return position;
}

function byteOf(sign: string): number {
  return sign.charCodeAt(0);
}
