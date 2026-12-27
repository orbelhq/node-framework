import { BrokenRule } from '../problem/index.ts';

/** A call on a lent connection: its method, and what it was given. */
export interface Call {
  readonly method: string | symbol;
  readonly inputs: readonly unknown[];
}

// `pg` takes the text of a query as `text`, and `mysql2` as `sql`, or both as it is.
type Statement = string | { readonly text?: string } | { readonly sql?: string };

const giveBack: ReadonlySet<unknown> = new Set(['release', 'end', 'destroy']);

// The methods of `mysql2` that send a statement.
const statements: ReadonlyMap<unknown, string> = new Map([
  ['beginTransaction', 'BEGIN'],
  ['commit', 'COMMIT'],
  ['rollback', 'ROLLBACK'],
]);

// A savepoint is inside the transaction: going back to one does not end it.
const boundary = /^\s*(begin|start\s+transaction|commit|end|abort|rollback(?!\s+((work|transaction)\s+)?to\b))\b/i;
const starts = /^\s*(begin|start)\b/i;
const commits = /^\s*(commit|end)\b/i;
// Without an option, such as a level of isolation.
const plain = /^\s*(begin|start|commit|end|abort|rollback)(\s+(work|transaction))?\s*;?\s*$/i;

function textOf(statement: Statement | undefined): string {
  if (typeof statement === 'string') {
    return statement;
  }

  return String(Object.entries(statement ?? {}).find(([name]) => name === 'text' || name === 'sql')?.[1]);
}

function withText(statement: Statement, text: string): Statement {
  return typeof statement === 'string' ? text : { ...statement, ['sql' in statement ? 'sql' : 'text']: text };
}

function refusal(text: string): BrokenRule {
  return new BrokenRule(
    starts.test(text)
      ? 'A transaction on a lent connection is a part of the one of Orbel: it has no option of its own.'
      : 'Orbel starts and ends the transaction of a lent connection: use database.transaction.',
  );
}

/**
 * The transactions that an ORM opens on a lent connection. Each one is a savepoint of the transaction of Orbel: a
 * `begin` would store on MySQL what the transaction wrote before it, and a `commit` would do so on both servers.
 */
export class Savepoints {
  readonly #newName: () => string;
  readonly #open: string[] = [];

  /** Takes what gives a name that no other savepoint of the transaction has. */
  constructor(newName: () => string) {
    this.#newName = newName;
  }

  /** The call to make in place of one that starts or ends a transaction, and any other call as it is. */
  translate(call: Call): Call {
    const { method, inputs } = call;
    const statement = statements.get(method);

    if (giveBack.has(method)) {
      throw refusal('');
    }

    if (statement !== undefined) {
      return { method: 'query', inputs: [this.#translated(statement), ...inputs] };
    }

    return method === 'query' || method === 'execute' ? { method, inputs: this.#queryOf(inputs) } : call;
  }

  #queryOf(inputs: readonly unknown[]): readonly unknown[] {
    const [statement, ...rest] = inputs as readonly [Statement, ...unknown[]];
    const text = textOf(statement);

    return boundary.test(text) ? [withText(statement, this.#translated(text)), ...rest] : inputs;
  }

  #translated(text: string): string {
    if (!plain.test(text)) {
      throw refusal(text);
    }

    return starts.test(text) ? this.#start() : this.#end(text);
  }

  #start(): string {
    const name = this.#newName();

    this.#open.push(name);

    return `SAVEPOINT ${name}`;
  }

  // An ORM ends the transaction that it opened, and no other.
  #end(text: string): string {
    const name = this.#open.pop();

    if (name === undefined) {
      throw refusal(text);
    }

    return commits.test(text) ? `RELEASE SAVEPOINT ${name}` : `ROLLBACK TO SAVEPOINT ${name}`;
  }
}
