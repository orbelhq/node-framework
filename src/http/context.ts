import type { PageRequest } from '../database/index.ts';
import { Problem } from '../problem/index.ts';
import { type AnyContext, type Exchange, type Output, PageOutput, PageQuery, type Route } from '../routing/index.ts';
import { isForm, messagesByField, type Outcome, type Schema } from '../schema/index.ts';
import { readJson } from './body.ts';
import { checkTag, entityTag } from './etag.ts';
import { invalid } from './failure.ts';
import { readForm } from './form.ts';
import { envelope } from './reply.ts';

// The input itself has the wrong shape: a list in place of an object, which no field can explain.
function malformed({ message }: { readonly message: string }): Problem {
  return new Problem(400, `The request body ${message}.`);
}

function accept<T>(outcome: Outcome<T>): T {
  if ('value' in outcome) {
    return outcome.value;
  }

  const whole = outcome.issues.find(({ path }) => path === '');

  throw whole ? malformed(whole) : invalid(messagesByField(outcome.issues));
}

function readQuery({ contract: { query } }: Route, { searchParams }: URL): unknown {
  return query && accept(query.check(query.readFields((name) => searchParams.getAll(name))));
}

function receive(schema: Schema<unknown>, request: Request): Promise<unknown> {
  return isForm(schema) ? readForm(request, schema) : readJson(request);
}

async function readBody(schema: Schema<unknown> | undefined, request: Request): Promise<unknown> {
  return schema && accept(schema.check(await receive(schema, request)));
}

function readPage({ contract }: Route, { searchParams }: URL): PageRequest {
  const paged = contract.returns instanceof PageOutput;
  const outcome = PageQuery.check(PageQuery.readFields((name) => (paged ? searchParams.getAll(name) : [])));

  if ('issues' in outcome) {
    throw new Problem(400, Object.values(messagesByField(outcome.issues)).flat().join(' '));
  }

  return { number: outcome.value.page, size: outcome.value.per_page };
}

/** What the handler of the route receives. Throws the problem of an input that its contract refuses. */
export async function readContext(route: Route, exchange: Exchange, params: AnyContext['params']): Promise<AnyContext> {
  const { request, url } = exchange;
  const session = route.contract.session?.authenticate(request);

  return {
    ...exchange,
    params,
    session,
    query: readQuery(route, url),
    page: readPage(route, url),
    body: await readBody(route.contract.body, request),
    location: (id) => `${url.pathname.replace(/\/$/, '')}/${encodeURIComponent(id)}`,
    checkPrecondition: <T>(output: Output<T>, current: T) => {
      checkTag(request.headers, entityTag(envelope(output, current)));
    },
  };
}
