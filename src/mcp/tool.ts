import type { z } from 'zod';

import {
  operationName,
  PageOutput,
  PageQuery,
  parsePath,
  pathSchemas,
  publicPath,
  type Route,
  type Segment,
} from '../routing/index.ts';
import { hasFile, isObject, type JsonSchema, jsonSchemaOf, objectSchemaOf } from '../validation/index.ts';
import type { Fields } from './message.ts';

/** The arguments of a call that cannot make a request. The agent reads the message, and tries again. */
export class ArgumentError extends Error {}

/** The properties of an object schema. */
interface Properties {
  readonly properties: Readonly<Record<string, JsonSchema>>;
  readonly required: readonly string[];
}

const none: Properties = { properties: {}, required: [] };

// The headers that speak of the body of the message, or ask for another answer than the one a tool gives.
const messageHeaders = ['Content-Type', 'Content-Length', 'Transfer-Encoding', 'Accept', 'Accept-Encoding'];
const conditions = ['If-Match', 'If-None-Match', 'If-Modified-Since', 'If-Unmodified-Since', 'Range'];

function propertiesOf(schema: z.ZodType | undefined): Properties {
  return { ...none, ...(schema && objectSchemaOf(schema)) };
}

function pathProperties(path: string): Properties {
  const properties = pathSchemas(path);

  return { properties, required: Object.keys(properties) };
}

function toText(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function isFilled(value: unknown): boolean {
  return typeof value === 'string' && !['', '.', '..'].includes(value);
}

function isId(value: unknown): boolean {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}

// A URL drops the parts `.` and `..`: the call would reach another path.
const parameterKinds = {
  int: { accepts: isId, expected: 'a whole number' },
  uuid: { accepts: isFilled, expected: 'a UUID' },
  text: { accepts: isFilled, expected: 'a text, and no dots alone' },
};

function argumentOf(kind: keyof typeof parameterKinds, name: string, given: Fields): string {
  const { accepts, expected } = parameterKinds[kind];

  if (!accepts(given[name])) {
    throw new ArgumentError(`The argument ${name} must be ${expected}.`);
  }

  return toText(given[name]);
}

function partOf({ kind, text }: Segment, given: Fields): string {
  return encodeURIComponent(kind === 'fixed' ? text : argumentOf(kind, text, given));
}

// A list repeats its key: `?tag=a&tag=b`. A null is nothing.
function queryPairs(name: string, value: unknown): [string, string][] {
  return [value ?? []].flat().map((one): [string, string] => [name, toText(one)]);
}

function pick(given: Fields, { properties }: Properties): readonly (readonly [string, unknown])[] {
  return Object.keys(properties).flatMap((name) => (Object.hasOwn(given, name) ? [[name, given[name]] as const] : []));
}

function requestHeaders(headers: Headers): Headers {
  const kept = new Headers(headers);

  [...messageHeaders, ...conditions].forEach((name) => {
    kept.delete(name);
  });
  kept.set('Content-Type', 'application/json');

  return kept;
}

function fieldsOf(schema: z.ZodType | undefined): Properties {
  return schema && isObject(jsonSchemaOf(schema, 'input')) ? propertiesOf(schema) : none;
}

function pageProperties({ returns }: Route['contract']): Properties {
  return returns instanceof PageOutput ? propertiesOf(PageQuery) : none;
}

function join(parts: readonly Properties[]): Properties {
  return {
    properties: Object.assign({}, ...parts.map(({ properties }) => properties)) as Properties['properties'],
    required: parts.flatMap(({ required }) => required),
  };
}

/** The JSON Schema of the input of a route, tool or not: its path, its query and the fields of its body. */
export function inputSchema({ path, contract }: Route): Fields {
  const { query, body } = contract;

  return {
    type: 'object',
    ...join([pathProperties(path), fieldsOf(query), pageProperties(contract), fieldsOf(body)]),
  };
}

/** A route that an agent calls by name, with one object for its path, its query and its body. */
export class Tool {
  readonly route: Route;
  readonly name: string;
  readonly #segments: readonly Segment[];
  readonly #query: Properties;
  readonly #body: Properties;

  constructor(route: Route) {
    const { contract, path } = route;

    this.route = route;
    this.name = operationName(route);
    this.#segments = parsePath(path);
    this.#query = join([propertiesOf(contract.query), pageProperties(contract)]);
    this.#body = bodyProperties(this.name, contract.body);
    checkNames(this.name, [pathProperties(path), propertiesOf(contract.query), pageProperties(contract), this.#body]);
  }

  /** The tool as `tools/list` shows it. */
  describe(): Fields {
    const { method, path, contract } = this.route;

    return {
      name: this.name,
      description: contract.summary ?? `${method} ${publicPath(path)}`,
      inputSchema: inputSchema(this.route),
      annotations: {
        readOnlyHint: method === 'GET',
        destructiveHint: method === 'DELETE',
        idempotentHint: method !== 'POST',
      },
    };
  }

  /** The request that the arguments stand for, with the credentials of the one that carried them. */
  toRequest({ url, headers }: Request, given: Fields): Request {
    const { method, contract } = this.route;
    const target = new URL(`/${this.#segments.map((segment) => partOf(segment, given)).join('/')}`, url);

    const pairs = pick(given, this.#query).flatMap(([name, value]) => queryPairs(name, value));
    const sent = contract.body && { body: JSON.stringify(Object.fromEntries(pick(given, this.#body))) };

    target.search = String(new URLSearchParams(pairs));

    return new Request(String(target), { method, headers: requestHeaders(headers), ...sent });
  }
}

function isPlain(body: z.ZodType): boolean {
  const json = jsonSchemaOf(body, 'input');

  return isObject(json) && !hasFile(json);
}

function bodyProperties(name: string, body: z.ZodType | undefined): Properties {
  if (body && !isPlain(body)) {
    throw new TypeError(`The tool ${name} needs a body that is an object, without a file.`);
  }

  return propertiesOf(body);
}

function checkNames(name: string, parts: readonly Properties[]): void {
  const names = parts.flatMap(({ properties }) => Object.keys(properties));

  if (new Set(names).size < names.length) {
    throw new TypeError(`The tool ${name} has two arguments of the same name.`);
  }
}
