import type { JsonSchema } from '../validation/index.ts';
import { type Field, hasField } from './fields.ts';
import { modelAt, type Names, namesOf } from './names.ts';
import { fieldsOf } from './schema.ts';

/** A resource to write: its names, its fields and the version that serves it. */
export interface Resource {
  readonly names: Names;
  readonly fields: readonly [Field, ...Field[]];
  readonly version: number;
}

/** A path of the document that makes no resource, and why. */
export interface Refused {
  readonly path: string;
  readonly reason: string;
}

/** What `make api` reads of an OpenAPI document. */
interface Operation {
  readonly requestBody?: JsonSchema;
}

interface Methods {
  readonly post?: Operation;
}

export interface ApiDocument {
  readonly paths: Readonly<Record<string, Methods>>;
}

const resourcePath = /^\/v(\d+)\/([a-z][a-z\d]*(?:-[a-z\d]+)*)$/g;

function isRecord(value: unknown): value is JsonSchema {
  return typeof value === 'object' && value !== null;
}

/** Reads a document, and throws for a text that is not an OpenAPI 3 document in JSON. */
export function parseDocument(text: string): ApiDocument {
  const document: unknown = JSON.parse(text);

  if (!isRecord(document) || !isRecord(document['paths'])) {
    throw new TypeError('This is not an OpenAPI document: it has no paths.');
  }

  return document as unknown as ApiDocument;
}

function partAt(document: unknown, pointer: string): unknown {
  return pointer
    .split('/')
    .slice(1)
    .map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'))
    .reduce((part, name) => (isRecord(part) ? part[name] : undefined), document);
}

/** A part of the document, with the parts that it refers to in place: `{ $ref: '#/components/schemas/Product' }`. */
function inline(document: ApiDocument, part: unknown, within: readonly string[]): unknown {
  return isRecord(part) ? inlineRecord(document, part, within) : part;
}

function inlineEach(document: ApiDocument, part: JsonSchema, within: readonly string[]): unknown {
  return Array.isArray(part)
    ? part.map((element) => inline(document, element, within))
    : Object.fromEntries(Object.entries(part).map(([name, value]) => [name, inline(document, value, within)]));
}

function inlineRecord(document: ApiDocument, part: JsonSchema, within: readonly string[]): unknown {
  const { $ref: pointer } = part;

  return typeof pointer === 'string' ? inlineReference(document, pointer, within) : inlineEach(document, part, within);
}

function inlineReference(document: ApiDocument, pointer: string, within: readonly string[]): unknown {
  const part = partAt(document, pointer);

  if (part === undefined || within.includes(pointer)) {
    throw new TypeError(`${pointer} is not in the document, or refers to itself`);
  }

  return inline(document, part, [...within, pointer]);
}

function bodyOf(document: ApiDocument, { requestBody }: Operation): JsonSchema {
  const schema = partAt(inline(document, requestBody, []), '/content/application~1json/schema');

  if (!isRecord(schema)) {
    throw new TypeError('its POST has no JSON body');
  }

  return schema;
}

/** A `POST /v1/products` of the document. */
interface Served {
  readonly post: Operation;
  readonly version: number;
  readonly path: string;
}

function resourceAt(document: ApiDocument, { version, path, post }: Served): Resource {
  if (version < 1) {
    throw new TypeError('the versions start at 1');
  }

  const fields = fieldsOf(bodyOf(document, post)).filter(({ name }) => name !== 'id');

  if (!hasField(fields)) {
    throw new TypeError('the body of its POST has no field');
  }

  return { names: namesOf(modelAt(path)), fields, version };
}

function resourceOrReason(document: ApiDocument, served: Served): Resource | Refused {
  try {
    return resourceAt(document, served);
  } catch (error) {
    return { path: `/v${String(served.version)}/${served.path}`, reason: (error as Error).message };
  }
}

function servedAt([written, { post }]: readonly [string, Methods]): readonly Served[] {
  const [match] = written.matchAll(resourcePath);

  if (post === undefined || match === undefined) {
    return [];
  }

  return [{ version: Number(match[1]), path: String(match[2]), post }];
}

/** The resource of each `POST /v1/products` of the document, or why it makes none. */
export function resourcesOf(document: ApiDocument): readonly (Resource | Refused)[] {
  return Object.entries(document.paths)
    .flatMap(servedAt)
    .map((served) => resourceOrReason(document, served));
}
