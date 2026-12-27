const longestWait = 3_600_000;
const longestMessage = 2000;

/** What the next attempt of a job depends on. The times are in milliseconds since 1970. */
export interface Trial {
  /** The number of the attempt, from 1. */
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly retryWait: number;
  readonly expiresAt: number | null;
}

/** What becomes of a job that failed: its next attempt, or none. */
export interface Failure {
  readonly message: string;
  /** When it is tried again: `null` when it is not. */
  readonly nextAt: number | null;
}

function cut(text: string, length = longestMessage): string {
  return text.replaceAll('\0', '').slice(0, length).toWellFormed();
}

type Refusal = Error & Readonly<Partial<Record<'severity' | 'code' | 'sqlState', unknown>>>;

// The SQLSTATE of an error that a server sent: `pg` calls it a code, as Node.js does those of the network.
function stateOf({ severity, code, sqlState }: Refusal): string {
  const state = severity === undefined ? sqlState : code;

  return typeof state === 'string' ? state : '';
}

// The class 42 is a query that is wrong, whose message names a table or a column. MySQL says 42000 for a syntax, and
// quotes the query.
function mayHoldValue(state: string): boolean {
  return state !== '' && !/^42(?!000)/.test(state);
}

function safeMessage(error: Refusal): string {
  const state = stateOf(error);

  return mayHoldValue(state)
    ? `The database refused the query with ${state}. Its message is left out, as it may hold a value.`
    : error.message || error.name;
}

/** The message of what a handler threw, as a row keeps it: never the value that a database refused. */
export function messageOfError(thrown: unknown): string {
  return cut(thrown instanceof Error ? safeMessage(thrown) : String(thrown));
}

const expired = 'the job expired';

/** What becomes, at this time, of a job whose attempt failed. The wait doubles each time, up to one hour. */
export function failureOf(
  { attempt, maxAttempts, retryWait, expiresAt }: Trial,
  now: number,
  message: string,
): Failure {
  if (attempt >= maxAttempts) {
    return { message, nextAt: null };
  }

  const nextAt = now + Math.min(retryWait * 2 ** (attempt - 1), longestWait);

  return expiresAt !== null && nextAt >= expiresAt
    ? { message: `${cut(message, longestMessage - expired.length - 2)}; ${expired}`, nextAt: null }
    : { message, nextAt };
}

/** Why a job that a worker found does not run, if so: its last lease ended, or its time is over. */
export function lapseOf({ attempt, maxAttempts, expiresAt }: Trial, now: number): string | undefined {
  if (attempt > maxAttempts) {
    return 'the lease ended';
  }

  return expiresAt !== null && expiresAt <= now ? expired : undefined;
}
