import type { z } from 'zod';

import { checkInput } from '../validation/index.ts';
import type { DeclaredJob } from './job.ts';

// What a TEXT of MySQL holds.
const mostBytes = 65_535;

// Neither a sentence of the schema nor the path in a record: both may hold a value of the payload.
function reasonOf(fields: DeclaredJob['fields'], { path: [field], code }: z.core.$ZodIssue): string {
  return field !== undefined && Object.hasOwn(fields, field) ? `${String(field)} (${code})` : code;
}

/**
 * The payload of a job, as its row keeps it. Throws when it is too large or does not follow its schema: the error names
 * the fields that the schema declares, and never a value.
 */
export async function payloadText({ name, payload: schema, fields }: DeclaredJob, payload: unknown): Promise<string> {
  const text = JSON.stringify(payload);

  if (Buffer.byteLength(text) > mostBytes) {
    throw new RangeError(`The payload of ${name} has more than ${String(mostBytes)} bytes: give it an id to read.`);
  }

  // The job reads what the row holds: a value that JSON changes is refused now, and not when the job runs.
  const { error } = await checkInput(schema, JSON.parse(text));

  if (error !== undefined) {
    const reasons = error.issues.map((issue) => reasonOf(fields, issue));

    throw new TypeError(`The payload of ${name} does not follow its schema: ${reasons.join(', ')}.`);
  }

  return text;
}
