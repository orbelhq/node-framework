import type { z } from 'zod';

import type { PageRequest } from '../data/index.ts';
import { Problem } from '../problem/index.ts';
import { PageQuery } from '../routing/index.ts';
import {
  checkInput,
  FieldsReader,
  hasFile,
  jsonSchemaOf,
  messageOf,
  messagesByField,
  nulFields,
  objectSchemaOf,
} from '../validation/index.ts';
import { readJson } from './body.ts';
import { invalid } from './failure.ts';
import { readForm } from './form.ts';

// The input itself has the wrong shape: a list in place of an object, which no field can explain.
function refusal(error: z.ZodError): Problem {
  const whole = error.issues.find(({ path }) => path.length === 0);

  return whole ? new Problem(400, whole.message) : invalid(messagesByField(error));
}

function refuseNul(value: unknown): void {
  const errors = nulFields(value);

  if (Object.keys(errors).length > 0) {
    throw invalid(errors);
  }
}

async function accept(schema: z.ZodType, value: unknown): Promise<unknown> {
  refuseNul(value);

  const { success, data: accepted, error } = await checkInput(schema, value);

  if (!success) {
    throw refusal(error);
  }

  return accepted;
}

// `?name=` is what a form sends for a field left empty: nothing.
function readQueryFields(fields: FieldsReader, { searchParams }: URL): Readonly<Record<string, unknown>> {
  return fields.read((name) => searchParams.getAll(name).filter(Boolean));
}

/** Reads the query string of a route. The schema is compiled once, with the route. */
export class QueryReader {
  readonly #schema: z.ZodType;
  readonly #fields: FieldsReader;

  constructor(schema: z.ZodType) {
    this.#schema = schema;
    this.#fields = new FieldsReader(objectSchemaOf(schema));
  }

  /** The query of a request. Throws a `422` that names every wrong field. */
  read(url: URL): Promise<unknown> {
    return accept(this.#schema, readQueryFields(this.#fields, url));
  }
}

/** Reads the body of a route: a form when a field of its schema is a file, and JSON otherwise. */
export class BodyReader {
  readonly #schema: z.ZodType;
  readonly #form: FieldsReader | undefined;
  readonly #largest: number | undefined;

  /** Reads a body of `largest` bytes at most, or of the limit of its type. */
  constructor(schema: z.ZodType, largest?: number) {
    const json = jsonSchemaOf(schema, 'input');

    this.#schema = schema;
    this.#largest = largest;
    this.#form = hasFile(json) ? new FieldsReader(json) : undefined;
  }

  /** The body of a request. Throws a `422` that names every wrong field, or a `400` for another shape. */
  async read(request: Request): Promise<unknown> {
    const sent = this.#form ? readForm(request, this.#form, this.#largest) : readJson(request, this.#largest);

    return accept(this.#schema, await sent);
  }
}

const pageFields = new FieldsReader(objectSchemaOf(PageQuery));

/** The page that a request asks for. A wrong position is no field of the resource: it answers `400`. */
export async function readPage(url: URL): Promise<PageRequest> {
  const { success, data: asked, error } = await checkInput(PageQuery, readQueryFields(pageFields, url));

  if (!success) {
    throw new Problem(400, messageOf(error));
  }

  return { number: asked.page, size: asked.per_page };
}
