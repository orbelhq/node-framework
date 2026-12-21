import { type Output, PageOutput, PageQuery, parsePath, type Route, successStatus } from '../routing/index.ts';
import { isForm, type JsonSchema, type Schema } from '../schema/index.ts';

/** The name and the version of an API, in its document. */
export interface Info {
  readonly title: string;
  readonly version: string;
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

function pathParameters(path: string): readonly JsonSchema[] {
  return parsePath(path)
    .filter(({ kind }) => kind !== 'fixed')
    .map(({ kind, text }) => ({
      name: text,
      in: 'path',
      required: true,
      schema: { type: kind === 'integer' ? 'integer' : 'string' },
    }));
}

function queryParameters(query: Schema<unknown>): readonly JsonSchema[] {
  const { properties, required = [] } = query.jsonSchema() as {
    readonly properties: Readonly<Record<string, JsonSchema>>;
    readonly required?: readonly string[];
  };

  return Object.entries(properties).map(([name, schema]) => ({
    name,
    in: 'query',
    required: required.includes(name),
    schema,
  }));
}

function parametersOf({ path, contract: { query, returns } }: Route): readonly JsonSchema[] {
  const queries = [query, returns instanceof PageOutput ? PageQuery : undefined];

  return [...pathParameters(path), ...queries.flatMap((schema) => (schema ? queryParameters(schema) : []))];
}

function envelopeSchema(returns: Output<unknown>): JsonSchema {
  const page = returns instanceof PageOutput && { meta: { $ref: '#/components/schemas/PageMeta' } };
  const properties = { data: returns.jsonSchema(), ...page };

  return { type: 'object', required: Object.keys(properties), properties };
}

function successOf(route: Route): JsonSchema {
  const { returns } = route.contract;
  const content = returns && jsonContent(envelopeSchema(returns));

  return { [successStatus(route)]: { description: returns ? 'Success' : 'Success, without a body', ...content } };
}

// The problems that the contract itself makes possible; `default` stands for any other one.
function problemsOf({ path, contract: { query, body, returns, session } }: Route): JsonSchema {
  const possible = [
    { status: 400, reason: body ?? returns instanceof PageOutput },
    { status: 401, reason: session },
    { status: 404, reason: path.includes('{') },
    { status: 422, reason: query ?? body },
  ];
  const statuses = possible.filter(({ reason }) => Boolean(reason)).map(({ status }) => String(status));

  return Object.fromEntries([...statuses, 'default'].map((status) => [status, problemReference]));
}

function requestBody(body: Schema<unknown> | undefined): JsonSchema {
  if (body === undefined) {
    return {};
  }

  const type = isForm(body) ? 'multipart/form-data' : 'application/json';

  return { requestBody: { required: true, content: { [type]: { schema: body.jsonSchema() } } } };
}

function security({ contract: { session } }: Route): JsonSchema {
  return session ? { security: [{ Session: [] }] } : {};
}

function operation(route: Route): JsonSchema {
  const { summary, body } = route.contract;
  const parameters = parametersOf(route);

  return {
    ...(summary !== undefined && { summary }),
    ...(parameters.length > 0 && { parameters }),
    ...requestBody(body),
    ...security(route),
    responses: { ...successOf(route), ...problemsOf(route) },
  };
}

function operations(routes: readonly Route[]): JsonSchema {
  return Object.fromEntries(routes.map((route) => [route.method.toLowerCase(), operation(route)]));
}

/** The OpenAPI 3.1 document of the routes, built from their contracts. */
export function openApiDocument(info: Info, routes: readonly Route[]): JsonSchema {
  const declared = Map.groupBy(routes, ({ path }) => path);
  const paths = Object.fromEntries(Array.from(declared, ([path, grouped]) => [path, operations(grouped)]));

  return { openapi: '3.1.0', info, paths, components };
}
