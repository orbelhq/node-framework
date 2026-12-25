import type { z } from 'zod';

import { type JsonSchema, objectSchemaOf } from '../validation/index.ts';

/** Work that a request leaves for later: its name, the schema of its payload and the function that will do it. */
export interface Job<Name extends string = string, Input = unknown> {
  readonly name: Name;
  readonly payload: z.ZodType<unknown, Input>;
  readonly handle: (payload: never) => unknown;
}

/** The payload that a job of this name takes, among several jobs. */
export type PayloadOf<J extends Job, Name extends string> = J extends Job<Name, infer Input> ? Input : never;

/**
 * Writes a job, for `app.jobs`: `job('orders.send_receipt', Receipt, sendReceipt)`. Its name is a domain, a point and a
 * verb, in snake_case. Its row keeps the payload in JSON, as it was given, and the function gets what the schema reads
 * there.
 */
export function job<Name extends string, T, Input extends object>(
  name: Name,
  payload: z.ZodType<T, Input>,
  handle: (payload: T) => unknown,
): Job<Name, Input> {
  return { name, payload, handle };
}

/** A job that the application knows, with the fields of its payload. */
export interface DeclaredJob extends Job {
  readonly fields: Readonly<Record<string, JsonSchema>>;
}

const jobName = /^[a-z][a-z0-9]*(_[a-z0-9]+)*\.[a-z][a-z0-9]*(_[a-z0-9]+)*$/;
const longestName = 100;

/** Checks the declaration of a job. Throws for a wrong name, and for a payload that is no object in JSON. */
export function declaredJob(declared: Job): DeclaredJob {
  const { name, payload } = declared;

  if (name.length > longestName || !jobName.test(name)) {
    throw new TypeError(
      `${JSON.stringify(name)} is no name of a job: write a domain, a point and a verb in snake_case, ` +
        `as orders.send_receipt, ${String(longestName)} characters at most.`,
    );
  }

  return { ...declared, fields: objectSchemaOf(payload).properties };
}
