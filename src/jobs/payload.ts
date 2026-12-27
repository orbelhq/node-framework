import type { z } from 'zod';

import { checkInput } from '../validation/index.ts';
import { BrokenRule } from '../problem/index.ts';
import type { DeclaredJob } from './job.ts';

// What a TEXT of MySQL holds.
const mostBytes = 65_535;

// Neither a sentence of the schema nor the path in a record: both may hold a value of the payload.
function reasonOf(fields: DeclaredJob['fields'], { path: [field], code }: z.core.$ZodIssue): string {
  return field !== undefined && Object.hasOwn(fields, field) ? `${String(field)} (${code})` : code;
}

function parsed(name: string, text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // The error of JSON.parse quotes the text.
    throw new TypeError(`The payload of ${name} is no JSON.`);
  }
}

/**
 * What the handler of a job gets of its row. Throws when the payload does not follow its schema: the error names the
 * fields that the schema declares, and never a value.
 */
export async function readPayload({ name, payload: schema, fields }: DeclaredJob, text: string): Promise<unknown> {
  const { data: payload, error } = await checkInput(schema, parsed(name, text));

  if (error !== undefined) {
    const reasons = error.issues.map((issue) => reasonOf(fields, issue));

    throw new BrokenRule(`The payload of ${name} does not follow its schema: ${reasons.join(', ')}.`);
  }

  return payload;
}

/** The payload of a job, as its row keeps it. Throws when it is too large or does not follow its schema. */
export async function payloadText(job: DeclaredJob, payload: unknown): Promise<string> {
  const text = JSON.stringify(payload);

  if (Buffer.byteLength(text) > mostBytes) {
    throw new BrokenRule(`The payload of ${job.name} has more than ${String(mostBytes)} bytes: give it an id to read.`);
  }

  // The job reads what the row holds: a value that JSON changes is refused now, and not when the job runs.
  await readPayload(job, text);

  return text;
}
