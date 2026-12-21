import { alternativesOf, type JsonSchema, type ObjectJsonSchema } from './json.ts';

/** One value of a query string, of the environment or of a form, before a schema reads it. */
export type Sent = string | File;

type Read = (sent: Sent) => unknown;

const decimalPattern = /^-?\d+(\.\d+)?$/;
const booleans = new Map<Sent, boolean>([
  ['true', true],
  ['1', true],
  ['false', false],
  ['0', false],
]);

function asSent(sent: Sent): Sent {
  return sent;
}

function toNumber(sent: Sent): unknown {
  return typeof sent === 'string' && decimalPattern.test(sent) ? Number(sent) : sent;
}

const readers: readonly (readonly [type: string, read: Read])[] = [
  ['string', asSent],
  ['integer', toNumber],
  ['number', toNumber],
  ['boolean', (sent) => booleans.get(sent) ?? sent],
];

// A text that is not written as its type stays as it is, and the check refuses it.
function readerOf(json: JsonSchema): Read {
  const types = alternativesOf(json).flatMap(({ type }) => type);
  const [, read = asSent] = readers.find(([type]) => types.includes(type)) ?? [];

  return read;
}

function isList(json: JsonSchema): boolean {
  return alternativesOf(json).some(({ type }) => type === 'array');
}

interface Field {
  readonly name: string;
  readonly read: Read;
  readonly isList: boolean;
}

// A key sent several times is a list: `?tag=a&tag=b`. Anywhere else, the first value counts.
function readField({ read, isList }: Field, sent: readonly Sent[]): unknown {
  const values = sent.map(read);

  return isList ? values : values[0];
}

/** Reads texts as the types that a schema declares: `?rank=2` gives the number 2 to an integer. */
export class FieldsReader {
  readonly #fields: readonly Field[];

  constructor({ properties }: ObjectJsonSchema) {
    this.#fields = Object.entries(properties).map(([name, json]) => ({
      name,
      read: readerOf(json),
      isList: isList(json),
    }));
  }

  /** The declared fields of a source, not checked yet: the ones that were not sent are left out. */
  read(valuesOf: (name: string) => readonly Sent[]): Readonly<Record<string, unknown>> {
    const sent = this.#fields.map((field) => ({ field, values: valuesOf(field.name) }));
    const present = sent.filter(({ values }) => values.length > 0);

    return Object.fromEntries(present.map(({ field, values }) => [field.name, readField(field, values)]));
  }
}
