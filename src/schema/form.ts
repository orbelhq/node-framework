import { type Fields, ObjectSchema, type PartialFields } from './object.ts';
import type { Schema } from './schema.ts';

/** The fields of a form, files included, sent as `multipart/form-data`. */
export class FormSchema<F extends Fields> extends ObjectSchema<F> {
  /** The largest body read, in bytes. */
  readonly largest: number;

  constructor(fields: F, largest: number) {
    super(fields);
    this.largest = largest;
  }

  override partial(): FormSchema<PartialFields<F>> {
    return new FormSchema(this.optionalFields(), this.largest);
  }
}

/**
 * The body of a route that receives files: `form({ title: string(), photo: file() })`. The whole form is read in
 * memory, up to 10 MB by default.
 */
export function form<const F extends Fields>(fields: F, largest = 10 << 20): FormSchema<F> {
  return new FormSchema(fields, largest);
}

/** Whether a body is read as a form, and not as JSON. */
export function isForm(schema: Schema<unknown>): schema is FormSchema<Fields> {
  return schema instanceof FormSchema;
}
