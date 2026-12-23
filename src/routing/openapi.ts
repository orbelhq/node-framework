import type { z } from 'zod';

import { hasFile, type JsonSchema, jsonSchemaOf, objectSchemaOf } from '../validation/index.ts';
import { answeredHeaders, type HeaderParameter, sentHeaders } from './headers.ts';
import { type Output, outputSchema, PageOutput, PageQuery } from './output.ts';
import { pathSchemas, publicPath } from './path.ts';
import { operationName, type Route, successStatus } from './route.ts';

/** The name and the version of an API, in its document. */
export interface Info {
  readonly title: string;
  readonly version: string;
}

/** A value of the path or of the query of a route, as the document describes it. */
export interface Parameter extends JsonSchema {
  readonly name: string;
  readonly in: 'path' | 'query';
  readonly required: boolean;
  readonly schema: JsonSchema;
}

/** The body of a route: its media type, a form when it holds a file, and its schema. */
export interface RequestBody {
  readonly type: string;
  readonly schema: JsonSchema;
}

const problemReference = { $ref: '#/components/responses/Problem' };

const components = {
  securitySchemes: { Session: { type: 'http', scheme: 'bearer' } },
  schemas: {
    Problem: {
      type: 'object',
      required: ['type', 'title', 'status'],
      properties: {
        type: { type: 'string' },
        title: { type: 'string' },
        status: { type: 'integer' },
        detail: { type: 'string' },
        instance: { type: 'string', format: 'uri-reference' },
        errors: { type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } } },
      },
    },
    PageMeta: {
      type: 'object',
      required: ['page', 'per_page', 'total', 'last_page'],
      properties: {
        page: { type: 'integer' },
        per_page: { type: 'integer' },
        total: { type: 'integer' },
        last_page: { type: 'integer' },
      },
    },
  },
  responses: {
    Problem: {
      description: 'An error, as problem details (RFC 9457)',
      content: { 'application/problem+json': { schema: { $ref: '#/components/schemas/Problem' } } },
    },
  },
};

function jsonContent(schema: JsonSchema): JsonSchema {
  return { content: { 'application/json': { schema } } };
}

function pathParameters(path: string): readonly Parameter[] {
  return Object.entries(pathSchemas(path)).map(([name, schema]) => ({ name, in: 'path', required: true, schema }));
}

function queryParameters(query: z.ZodType): readonly Parameter[] {
  const { properties, required = [] } = objectSchemaOf(query);

  return Object.entries(properties).map(([name, schema]) => ({
    name,
    in: 'query',
    required: required.includes(name),
    schema,
  }));
}

/** The values that a route takes in its path, its query, with the page of a list, and its headers. */
export function parametersOf(route: Route): readonly (Parameter | HeaderParameter)[] {
  const {
    path,
    contract: { query, returns },
  } = route;
  const queries = [query, returns instanceof PageOutput ? PageQuery : undefined];

  const inQuery = queries.flatMap((schema) => (schema ? queryParameters(schema) : []));

  return [...pathParameters(path), ...inQuery, ...sentHeaders(route)];
}

function envelopeSchema(returns: Output<unknown>): JsonSchema {
  const page = returns instanceof PageOutput && { meta: { $ref: '#/components/schemas/PageMeta' } };
  const properties = { data: outputSchema(returns), ...page };

  return { type: 'object', required: Object.keys(properties), properties };
}

function successOf(route: Route): JsonSchema {
  const { returns } = route.contract;
  const content = returns && jsonContent(envelopeSchema(returns));

  const description = returns ? 'Success' : 'Success, without a body';

  return { [successStatus(route)]: { description, ...answeredHeaders(route), ...content } };
}

// The problems that the contract itself makes possible; `default` stands for any other one.
function problemsOf({
  path,
  contract: { query, body, returns, session, precondition, idempotent },
}: Route): JsonSchema {
  const possible = [
    { status: 400, reason: idempotent ?? body ?? returns instanceof PageOutput },
    { status: 401, reason: session },
    { status: 404, reason: path.includes('{') },
    { status: 409, reason: idempotent },
    { status: 412, reason: precondition },
    { status: 422, reason: idempotent ?? query ?? body },
    { status: 428, reason: precondition === 'required' },
  ];
  const statuses = possible.filter(({ reason }) => Boolean(reason)).map(({ status }) => String(status));

  return Object.fromEntries([...statuses, 'default'].map((status) => [status, problemReference]));
}

/** The body that a route takes, if it takes one. */
export function bodyOf({ contract: { body } }: Route): RequestBody | undefined {
  if (body === undefined) {
    return undefined;
  }

  const schema = jsonSchemaOf(body, 'input');

  return { type: hasFile(schema) ? 'multipart/form-data' : 'application/json', schema };
}

function requestBody(route: Route): JsonSchema {
  const body = bodyOf(route);

  return body ? { requestBody: { required: true, content: { [body.type]: { schema: body.schema } } } } : {};
}

function security({ contract: { session } }: Route): JsonSchema {
  return session ? { security: [{ Session: [] }] } : {};
}

function operation(route: Route): JsonSchema {
  const { summary } = route.contract;
  const parameters = parametersOf(route);

  return {
    operationId: operationName(route),
    ...(summary !== undefined && { summary }),
    ...(parameters.length > 0 && { parameters }),
    ...requestBody(route),
    ...security(route),
    responses: { ...successOf(route), ...problemsOf(route) },
  };
}

function operations(routes: readonly Route[]): JsonSchema {
  return Object.fromEntries(routes.map((route) => [route.method.toLowerCase(), operation(route)]));
}

/** The OpenAPI 3.1 document of the routes, built from their contracts. */
export function openApiDocument(info: Info, routes: readonly Route[]): JsonSchema {
  const declared = Map.groupBy(routes, ({ path }) => publicPath(path));
  const paths = Object.fromEntries(Array.from(declared, ([path, grouped]) => [path, operations(grouped)]));

  return { openapi: '3.1.0', info, paths, components };
}
