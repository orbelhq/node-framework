import { isSensitive, longestText } from './sensitive.ts';

/** What a line adds to its message, such as `{ order_id: 3 }`: never a value that a client gave. */
export type LogFields = Readonly<Record<string, string | number | boolean | null>>;

const most = 20;
const longestName = 50;
const snakeCase = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;
const announced =
  /(^|_)(address|authorization|body|cookie|email|headers|ip|key|name|password|phone|query|secret|token|url)$/;

type Entry = readonly [name: string, value: unknown];

/** A field that a line does not hold, and why. */
export interface Omission {
  readonly name: string;
  readonly reason: string;
}

function isText(value: string): boolean {
  return value.length <= longestText && !/\p{Cc}/u.test(value) && !isSensitive(value);
}

// The types do not hold a project in JavaScript, nor a value that was read as `any`.
function isSimple(value: unknown): boolean {
  return value === null || ['string', 'boolean'].includes(typeof value) || Number.isFinite(value);
}

const rules: readonly (readonly [reason: string, isBroken: (entry: Entry) => boolean])[] = [
  ['its name is not in snake_case', ([name]) => name.length > longestName || !snakeCase.test(name)],
  ['its name announces a secret or a personal value', ([name]) => announced.test(name)],
  ['its value is not a text, a number, a boolean or null', ([, value]) => !isSimple(value)],
  ['its text is too long or looks like a personal value', ([, value]) => typeof value === 'string' && !isText(value)],
];

function reasonOf(entry: Entry): string | undefined {
  return rules.find(([, isBroken]) => isBroken(entry))?.[0];
}

/** The first 20 fields that a line may hold. The others are left out: the log never fails for them. */
export function writableFields(fields: LogFields): LogFields | null {
  const writable = Object.entries(fields).filter((entry) => reasonOf(entry) === undefined);

  return writable.length === 0 ? null : Object.fromEntries(writable.slice(0, most));
}

/** The fields that a line leaves out, for the developer who gave them. */
export function leftOut(fields: LogFields): readonly Omission[] {
  const told = Object.entries(fields).map((entry) => ({ name: entry[0], reason: reasonOf(entry) }));
  const extra = told.filter(({ reason }) => reason === undefined).slice(most);

  return told
    .flatMap(({ name, reason }) => (reason === undefined ? [] : [{ name, reason }]))
    .concat(extra.map(({ name }) => ({ name, reason: `a line holds ${String(most)} fields` })));
}
