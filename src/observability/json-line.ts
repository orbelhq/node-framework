export const MAX_VALUE_BYTES = 1_024;
const MAX_LINE_BYTES = 4_096;

export const TRUNCATED = "truncated";
export const HIDDEN = "[redacted]";

const TRUNCATED_FIELD = `"${TRUNCATED}":true`;
const BYTES_AROUND_FIELDS = Buffer.byteLength(`{${TRUNCATED_FIELD}}\n`);

/** Never longer than what a pipe takes at once, when it is written alone. */
export function jsonLine(fields: Iterable<readonly [string, unknown]>): string {
  const parts: string[] = [];
  let size = BYTES_AROUND_FIELDS;
  let isCut = false;

  for (const [name, value] of fields) {
    const part = `${JSON.stringify(name)}:${jsonValue(value)}`;
    const length = Buffer.byteLength(part) + 1;
    const isKept = name !== TRUNCATED && size + length <= MAX_LINE_BYTES;

    if (isKept) {
      parts.push(part);
      size += length;
    }

    isCut ||= name === TRUNCATED ? value === true : !isKept || isLong(value);
  }

  return `{${[...parts, ...(isCut ? [TRUNCATED_FIELD] : [])].join(",")}}\n`;
}

/** Without half a character, and without more bytes than that in JSON. */
export function cutText(text: string, longest = MAX_VALUE_BYTES): string {
  if (text.length <= longest && jsonSize(text) <= longest) {
    return text;
  }

  let kept = "";
  let size = 0;

  for (const character of text) {
    size += jsonSize(character);

    if (size > longest) {
      break;
    }

    kept += character;
  }

  return kept;
}

/** One character can take six bytes in JSON. */
export function jsonSize(text: string): number {
  return Buffer.byteLength(JSON.stringify(text)) - 2;
}

function isLong(value: unknown): boolean {
  return typeof value === "string" && cutText(value) !== value;
}

/** An object could hold a secret, so it is never written. */
function jsonValue(value: unknown): string {
  switch (typeof value) {
    case "string":
      return JSON.stringify(cutText(value));
    case "number":
      return JSON.stringify(Number.isFinite(value) ? value : String(value));
    case "boolean":
      return JSON.stringify(value);
    default:
      return JSON.stringify(value === null ? null : HIDDEN);
  }
}
