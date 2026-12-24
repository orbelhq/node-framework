// How many causes of an error are told: one may name itself, or an error that does.
const deepest = 3;

// What a database says of its refusal, besides a message, a detail and a query that hold the values of the client.
const facts = ['code', 'errno', 'sqlState', 'table', 'column', 'constraint'] as const;

type Failure = Error & Readonly<Partial<Record<(typeof facts)[number] | 'severity', unknown>>>;

// The SQLSTATE of an error that a server sent: `pg` calls it a code, as Node.js does those of the network.
function stateOf({ severity, code, sqlState }: Failure): string {
  const state = severity === undefined ? sqlState : code;

  return typeof state === 'string' ? state : '';
}

// The class 42 is a query that is wrong, whose message names a table or a column. MySQL says 42000 for a syntax, and
// quotes the query.
function mayHoldValue(state: string): boolean {
  return state !== '' && !/^42(?!000)/.test(state);
}

function safeMessage(error: Failure): string {
  const state = stateOf(error);

  return mayHoldValue(state)
    ? `The database refused the query with ${state}. Its message is left out, as it may hold a value.`
    : error.message;
}

function factsOf(error: Failure): Readonly<Record<string, unknown>> {
  const known = facts.map((name) => [name, error[name]] as const);

  return Object.fromEntries(known.filter(([name, value]) => typeof value === (name === 'errno' ? 'number' : 'string')));
}

/** An error as the log tells it, with what caused it. */
export interface ErrorRecord {
  readonly name: string;
  readonly message: string;
  readonly stack: string;
  readonly cause?: ErrorRecord;
}

/** What the log tells of an error: never the value that a database refused, which may be a name or an address. */
export function describeError(error: Error, depth = deepest): ErrorRecord {
  const { name, cause } = error;
  const message = safeMessage(error);
  // The stack starts with the message.
  const stack = String(error.stack).replace(error.message, () => message);

  return {
    name,
    message,
    stack,
    ...factsOf(error),
    ...(depth > 0 && cause instanceof Error && { cause: describeError(cause, depth - 1) }),
  };
}

function errorsIn(error: Error): readonly unknown[] {
  return [error.cause, ...(error instanceof AggregateError ? (error.errors as readonly unknown[]) : [])];
}

// An error that is too deep to be told may be one of a server.
function mayBeOfServer(error: unknown, depth = deepest): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  return depth < 0 || stateOf(error) !== '' || errorsIn(error).some((one) => mayBeOfServer(one, depth - 1));
}

function toError({ message, cause, ...facts }: ErrorRecord): Error {
  return Object.assign(new Error(message, cause && { cause: toError(cause) }), facts);
}

/** A value of the log: an error that a database refused with is another one, without the value of the client. */
export function withoutValues(value: unknown): unknown {
  return mayBeOfServer(value) ? toError(describeError(value as Error)) : value;
}
