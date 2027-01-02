import { isUtf8 } from "node:buffer";

const ENCODED_BYTE = /%([0-9a-f]{2})/gi;
/** Half of an emoji: no field accepts it. */
const NOT_UTF8 = "\ud800";

/** What an address says, where `%C3%A9` is `é`. */
export function percentDecoded(written: string): string {
  const bytes = written.replaceAll(ENCODED_BYTE, (_, digits: string) =>
    String.fromCharCode(Number.parseInt(digits, 16)),
  );
  // Node.js gives an address with one character for each byte.
  const decoded = Buffer.from(bytes, "latin1");

  return isUtf8(decoded) ? decoded.toString("utf8") : NOT_UTF8;
}
