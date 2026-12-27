import { isSensitive, longestText } from './sensitive.ts';

/** What a line adds to its message, such as `{ order_id: 3 }`: never a value that a client gave. */
export type LogFields = Readonly<Record<string, string | number | boolean | null>>;

const most = 20;
const longestName = 50;
const snakeCase = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;
const announced =
  /(^|_)(address|authorization|body|cookie|email|headers|ip|key|name|password|phone|query|secret|token|url)$/;

function isName(name: string): boolean {
  return name.length <= longestName && snakeCase.test(name) && !announced.test(name);
}

function isText(value: string): boolean {
  return value.length <= longestText && !/\p{Cc}/u.test(value) && !isSensitive(value);
}

// The types do not hold a project in JavaScript, nor a value that was read as `any`.
function isValue(value: unknown): boolean {
  if (typeof value === 'string') {
    return isText(value);
  }

  return value === null || typeof value === 'boolean' || Number.isFinite(value);
}

/** The first 20 fields that a line may hold. The others are left out: the log never fails for them. */
export function writableFields(fields: LogFields): LogFields | null {
  const writable = Object.entries(fields).filter(([name, value]) => isName(name) && isValue(value));

  return writable.length === 0 ? null : Object.fromEntries(writable.slice(0, most));
}
