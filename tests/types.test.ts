import { resolve } from 'node:path';
import { expect, test } from 'bun:test';

import ts from 'typescript';

// What a project writes, and what the compiler has to say of it. No directive may expect an error (AGENTS.md, Never).
const start = `
import { z } from 'zod';
import { accepted, type App, type Authenticator, created, Reply, route, versioned } from '../src/index.ts';
import { job, schedule, ScheduledRun } from '../src/jobs/index.ts';

const Payment = z.object({ id: z.string() });
const payment = { id: '9' };
const place = { location: '/v1/payments/9' };
declare const accounts: Authenticator<{ readonly account: string }>;
declare const mixed: Authenticator<{ readonly account: string } | { readonly name: string }>;
declare const status: 200 | 204;
declare const names: Authenticator<{ readonly name: string }>;
declare const app: App;
const Copy = z.object({ copies: z.int().default(1) });
const copyJob = job('orders.copy', Copy);
const payJob = job('orders.pay', Payment);
const jobs = app.queue(payJob, copyJob);
`;

const accepts = [
  "app.jobs(() => [schedule(job('orders.cancel_unpaid', ScheduledRun), '0 3 * * *', { missed: 'skip' })])",
  "route.post('/a').creates(Payment).handle(() => created(payment, place))",
  "route.post('/a').creates(Payment).handle(() => new Response(null, { status: 303 }))",
  "route.post('/a').accepts(Payment).handle(() => accepted(payment, place))",
  "route.post('/a').returns(Payment).handle(() => new Reply(payment, { status: 200 }))",
  'new Reply<typeof payment>(payment, { status: 200 })',
  "route.delete('/a').handle(() => new Reply(undefined, { status: 204 }))",
  "route.post('/a').requireSession(accounts).idempotent().handle(() => undefined)",
  "route.group('/a').requireSession(accounts).post('').idempotent().handle(() => undefined)",
  "route.post('/a').idempotent().handle(() => undefined)",
  'versioned(Payment, (shown) => shown.version)',
  'versioned(Payment, (shown: { id: string; revision: number }) => shown.revision)',
  "jobs.enqueue('orders.pay', payment)",
  "jobs.enqueue('orders.copy', {}, { key: 'a' })",
  'copyJob.handle(({ copies }, { id }) => copies.toFixed() + id)',
  'app.jobs((one: App) => [copyJob.handle(() => one.queue(copyJob))])',
];

const refusals = [
  ["route.post('/a').creates(Payment).handle(() => payment)", /not assignable/],
  ["route.post('/a').creates(Payment).handle(() => new Reply(created(payment), { status: 201 }))", /not assignable/],
  ["route.post('/a').accepts(Payment).handle(() => new Reply(payment, { status: 202 }))", /not assignable/],
  ["route.delete('/a').handle(() => new Reply(payment, { status: 204 }))", /not assignable to .*undefined/],
  [
    "route.get('/a').returns(Payment).handle(() => new Reply(payment, { status: 204 }))",
    /not assignable to .*undefined/,
  ],
  ['new Reply(payment, { status })', /not assignable to .*undefined/],
  ["route.post('/a').requireSession(names).idempotent()", /has an account, a text/],
  ["route.group('/a').requireSession(names).post('').idempotent()", /has an account, a text/],
  ["route.post('/a').requireSession(mixed).idempotent()", /has an account, a text/],
  ['versioned(Payment, (shown) => shown.revision)', /'revision' does not exist/],
  ["jobs.enqueue('orders.other', payment)", /not assignable to .*orders\.pay/],
  ["jobs.enqueue('orders.pay', { id: 9 })", /not assignable to type 'string'/],
  ["job('orders.pay', z.string())", /not assignable/],
  ['copyJob.handle(({ pages }) => pages)', /'pages' does not exist/],
  ['app.jobs(() => [copyJob])', /not assignable to type 'HandledJob \| ScheduledJob'/],
  ["schedule(job('orders.close', ScheduledRun), '0 3 * * *', { key: 'day' })", /'key' does not exist/],
  ["schedule(payJob, '0 3 * * *')", /not assignable to .*never/],
] as const;

// One program for every line: loading the types is what takes time.
function errorsOf(lines: readonly string[]): readonly string[] {
  const file = resolve('tests/project.ts');
  const text = [start.replaceAll('\n', ' '), ...lines.map((line) => `void (${line});`)].join('\n');
  const { config } = ts.readConfigFile(resolve('tsconfig.json'), ts.sys.readFile.bind(ts.sys)) as { config: object };
  const { options } = ts.parseJsonConfigFileContent(config, ts.sys, resolve('.'));
  const host = ts.createCompilerHost(options);
  const read = host.getSourceFile.bind(host);

  host.getSourceFile = (name, version) =>
    name === file ? ts.createSourceFile(name, text, version) : read(name, version);

  const program = ts.createProgram([file], options, host);
  const errors = lines.map(() => '');

  for (const { start: position = 0, messageText } of program.getSemanticDiagnostics(program.getSourceFile(file))) {
    errors[text.slice(0, position).split('\n').length - 2] = ts.flattenDiagnosticMessageText(messageText, ' ');
  }

  return errors;
}

const errors = errorsOf([...accepts, ...refusals.map(([line]) => line)]);

test.each(accepts.map((line, index) => [line, errors[index]] as const))('%s compiles', (_line, error) => {
  expect(error).toBe('');
});

test.each(refusals.map(([line, reason], index) => [line, errors[accepts.length + index], reason] as const))(
  '%s does not compile',
  (_line, error, reason) => {
    expect(error).toMatch(reason);
  },
);
