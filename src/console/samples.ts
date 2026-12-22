import { z } from 'zod';

import type { JsonSchema } from '../validation/index.ts';

/** The code of a text or a number. Every text is quoted, so what the document says never becomes code. */
export function codeOf(value: unknown): string {
  const code = JSON.stringify(value);

  return typeof value === 'string' && !/['"\\]/.test(code.slice(1, -1)) ? `'${value}'` : code;
}

export function numbersOf(schema: JsonSchema, keywords: readonly string[]): readonly number[] {
  return keywords.map((keyword) => schema[keyword]).filter((bound) => typeof bound === 'number');
}

/** The numbers worth a try: plain ones, then those around the bounds and between them. */
export function numbersNear(schema: JsonSchema): readonly number[] {
  const bounds = numbersOf(schema, ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum']);
  const steps = numbersOf(schema, ['multipleOf']).flatMap((step) => [step, step * 2]);
  const middle = bounds.reduce((sum, bound) => sum + bound, 0) / Math.max(bounds.length, 1);
  const plain = schema['type'] === 'integer' ? [1, 2] : [1.5, 2.5];

  return [...plain, ...steps, ...bounds.flatMap((bound) => [bound, bound + 1, bound - 1]), middle, middle / 2];
}

export function textOf(letter: string, length: number): string {
  return length > 20 ? `'${letter}'.repeat(${String(length)})` : codeOf(letter.repeat(length));
}

/** Two values, the same one twice when there is no other. */
export function twoOf(values: readonly unknown[]): readonly [first: string, second: string] {
  const [first, second] = [...values, ...values].map(codeOf);

  if (first === undefined || second === undefined) {
    throw new TypeError('no example value fits its schema');
  }

  return [first, second];
}

/** The two first values that the schema accepts. */
export function samplesOf(schema: JsonSchema, values: readonly unknown[]): readonly [first: string, second: string] {
  const checker = z.fromJSONSchema(schema);

  return twoOf([...new Set(values)].filter((value) => checker.safeParse(value).success));
}

export function lengthOf(schema: JsonSchema): number {
  const [least = 0] = numbersOf(schema, ['minLength']);
  const [most = 3] = numbersOf(schema, ['maxLength']);

  return Math.max(least, Math.min(most, 3));
}
