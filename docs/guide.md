# Guide of Orbel for Node.js and TypeScript

How to build an API with `@orbel/framework`, from an empty project to a server. [AGENTS.md of the skeleton](https://github.com/orbelhq/node/blob/1.x/AGENTS.md)
has the rules that `npm run check` keeps, and its [skills](https://github.com/orbelhq/node/tree/1.x/.ai/skills) the steps
of each task.

- [Start](#start)
- [TypeScript](#typescript)
- [A route](#a-route)
- [Answers](#answers)
- [Errors](#errors)
- [Two forms of a domain](#two-forms-of-a-domain)
- [The database](#the-database)
- [Two clients at once](#two-clients-at-once)
- [A request sent twice](#a-request-sent-twice)
- [Background jobs](#background-jobs)
- [Sessions](#sessions)
- [Work that ends later, and clients that leave](#work-that-ends-later-and-clients-that-leave)
- [Tests](#tests)
- [Going online](#going-online)

## Start

You need Node.js 26 or later. It runs the TypeScript of your project as it is: there is nothing to compile, and no other
runtime.

```bash
git clone https://github.com/orbelhq/node my-api
cd my-api
npm install
cp .env.example .env
npx orbel make resource Product name:string price:number
npm run dev
```

http://localhost:8000/docs shows the routes, and sends requests to them.

| Command         | What it does                                                                         |
| --------------- | ------------------------------------------------------------------------------------ |
| `npm run dev`   | Applies the migrations, serves, and starts again at each change                      |
| `npm test`      | Runs the tests with the runner of Node.js: every line and function is covered        |
| `npm run check` | Format, types, lint and layers, guard, tests, audit: the work is done when it passes |
| `npm start`     | Serves the TypeScript, as the container does                                         |
| `npm run build` | Writes JavaScript in `dist/`, for a host that wants it: `node dist/src/main.js`      |

## TypeScript

Node.js removes the types and runs the rest, so a project uses only the TypeScript that has nothing to generate:
`erasableSyntaxOnly` refuses an `enum`, a `namespace` and a parameter property. An import names its file with its
extension, `./user.service.ts`, and a type is imported with `type`.

There is no decorator and nothing to register: a route is a value, and its types come from what you write once.

```ts
import { z } from 'zod';

import { type App, created, route, type RouteList } from '@orbel/framework';

import { ProductService } from './product.service.ts'; // it writes the queries, with app.database

const Product = z.object({ id: z.int(), name: z.string(), price: z.number() });
const CreateProductParams = Product.omit({ id: true });

export function productsRoutes(app: App): RouteList {
  const products = new ProductService(app.database);

  return [
    route
      .get('/products/{id:int}')
      .returns(Product)
      .handle(({ params }) => products.find(params.id)), // params.id is a number
    route
      .post('/products')
      .body(CreateProductParams)
      .creates(Product)
      .handle(async ({ body }) => created(await products.create(body))), // body is { name, price }
  ];
}
```

The package has its declarations, which compile with `moduleResolution` at `nodenext` or `bundler`, and
`skipLibCheck: false`. What would fail at the first request does not compile: a value that is not the one of `returns`, a
`Reply` of `204` with a body, or `.idempotent()` on a session that has no `account`.

A method of a controller names what it reads:

```ts
readonly show = ({ params }: Context<{ params: ById }>): Promise<Product> => this.#service.find(params.id);
```

## A route

| Call                                                       | What it says                                                                 |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `route.get('/users/{id:int}')`                             | The method and the path: `{id:int}`, `{key:uuid}`, or `{slug}` for a text    |
| `.query(schema)`, `.body(schema)`                          | What the client sends, checked before the handler. A `z.file()` makes a form |
| `.returns(schema)`, `.creates(schema)`, `.accepts(schema)` | What it answers: `200`, `201` or `202`. Without one, `204`                   |
| `.precondition()`, `.requirePrecondition()`                | Reads `If-Match`; `428` without it for the second                            |
| `.idempotent()`                                            | One write per `Idempotency-Key`                                              |
| `.requireSession(sessions)`                                | `401` without a session, and types `session`                                 |
| `.cache(3600)`                                             | The seconds that a client keeps the answer without asking again              |
| `.use(middleware)`, `.mcp()`, `.summary(text)`             | A middleware, a tool for the AI agents, and the text of the OpenAPI document |

`route.group('/admin').requireSession(sessions).routes((admin) => [...])` shares them.

## The domains and the versions

Each folder of `src/` is a domain, and Orbel serves it without a line that lists it. When the API starts, it opens the
domains in the order of their names, and calls the functions that these files export, right in the folder of the domain:

| File              | Exports                                                                           |
| ----------------- | --------------------------------------------------------------------------------- |
| `user.routes.ts`  | `usersRoutes(app)`, the routes                                                    |
| `order.module.ts` | `ordersModule(app)`, the routes of a domain in layers, in place of the file above |
| `user.jobs.ts`    | `usersJobs(app)`, what does the jobs. A module exports `ordersJobs(app)` itself   |

`bootstrap/app.ts` holds only what the project adds, such as its middlewares:

```ts
export function api(config: Config): App {
  return new App(config).use(throttle({ requests: 60, seconds: 60 }));
}
```

The routes are under `/v1`, and `/v1/users` is also `/users` with `Accept-Version: 1`. To break the clients of one domain:

1. `npx orbel version new` writes `.versions(2)` in `bootstrap/app.ts`: `/v2` is open, and every domain answers there as in
   `/v1`.
2. Export `usersRoutesV2`, or `ordersModuleV2`, beside the first one. It answers in `/v2`, and in the next versions until
   another one does. Without a route, the domain leaves `/v2`.
3. `npx orbel version deprecate --sunset=2027-07-01 1` tells the clients of `/v1` when it ends.

An entry of a version that is not open yet is never public: `npx orbel routes` names it.

The API does not start, and says why, when a domain would answer nobody or in two ways: a name such as `usersRoute` or
`usersRoutesV1`, two functions for one version, a controller without routes, layers without a module.

Routes without a version, such as those of a webhook, are in `payment.webhooks.ts`, right in the folder of the
domain, even when it has layers. `bootstrap/app.ts` serves them: `app.routes(paymentsWebhooks)`.

## Answers

A handler returns a value, and the route gives it its shape: `{"data": ...}`, and only the fields of the schema.

```ts
created(product); // 201, Location: the path of the request, then the id
created(post, post.slug); // 201, with another name than its id
created(payment, { location: `/v1/payments/${payment.id}` }); // 201, out of the path of the request
accepted(job, { location: `/v1/jobs/${job.id}`, retryAfter: 5 }); // 202
new Reply(report, { status: 200, headers: { 'Cache-Control': 'public, max-age=60' } });
```

A `GET` has an `ETag`, and answers `304` to the client that already has it. For a model with a version of its own, the
`ETag` is this version:

```ts
const OrderResponse = versioned(z.object({ id: z.uuid(), total: z.int() }), (order) => order.version);
```

The `200` of an action that shows this model has the tag too: after `POST /v1/orders/7/pay`, the `ETag` is the new version,
`"2"`, which the client sends in the `If-Match` of its next change, without reading the order again.

This tag says nothing of the fields: when a release shows other ones for the same version, a client keeps the old answer
until the version changes.

## Errors

Every error is a problem of RFC 9457, `application/problem+json`, whose `instance` is the id of the request in the log. A
domain names no status: it throws, and `order.module.ts` or `bootstrap/app.ts` says what the client gets.

```ts
app.problems(
  [OrderClosed, { status: 409, title: 'The order is closed' }],
  [PreconditionFailed, { status: 412, type: 'https://example.com/problems/changed' }],
);
```

In a flat domain, `new RefusedError('The user is already deactivated.')` of `@orbel/framework/domain` answers `409` by
itself. An unknown id answers `404`, a taken unique value and a wrong field `422`, and any other error a `500`, which tells the client nothing of its cause unless `APP_DEBUG` is on.

## Two forms of a domain

Each folder of `src/` is a domain. Both forms are complete projects in
[`examples/`](https://github.com/orbelhq/node/tree/1.x/examples), with their tests.

**Flat**, the form that `orbel make resource` writes, for a domain that mostly reads and stores:

```text
src/users/
  user.routes.ts       the endpoints
  user.controller.ts   what answers each of them
  user.params.ts       what a client may send
  user.response.ts     the public JSON
  user.service.ts      the use cases, on the table
  user.ts              the model and its rules
  welcome.job.ts       a job that a request leaves for later, if any
  user.jobs.ts         what does the jobs: it calls the service, as the controller does
```

The name of the model may be left out, `service.ts`: the checks hold both to the same rules.

**In layers**, for a domain whose rules weigh more than its storage, such as `Orders`:

```text
src/orders/
  domain/          Order, its errors, and the port Orders: pure TypeScript
  application/     PlaceOrder, PayOrder: a class for each use case
  infrastructure/  SqlOrders, the adapter of the port, and the jobs, if any: they call a use case
  interfaces/      the routes, the controller, the params and the response
  order.module.ts  binds the port to its adapter, and gives the errors a status
```

`npm run lint` holds each file to its role. In `domain/`, an import that leaves the folder, `fetch`, `process` and
`Request` are refused, so that the rules of an order run without a database and without HTTP:

```ts
test('a closed order changes no more', () => {
  assert.throws(() => order.pay().cancel(), /already paid/);
});
```

Only `infrastructure/` reads and writes the database. When another domain calls this one, `order.service.ts`, beside the
layers, gets the `Database`, hands it to the adapters and gives the use cases: it opens no table and writes no query.

In both forms, `app.database` goes from the routes or the module to the constructor of a service or of an adapter.
`orbel check` refuses a query or a transaction written there, in a controller or in
`bootstrap/`, and the import of Kysely or of a driver such as `pg`. It reads the types: another name, a function or a class
that opens the table for the routes changes nothing. A service gives rows, never its table; a port is called by a use case.

Start flat. Move to the layers when the rules ask for it, and never mix both in one domain.

## The database

The service of a domain writes its queries with [Kysely](https://kysely.dev), on the `Database` that the routes hand it.
`$extendTables` types them with the columns of the domain:

```ts
import { found, type Page, type PageRequest, sorted, TakenError } from '@orbel/framework/data';
import type { Database } from '@orbel/framework/database';
import type { Generated } from 'kysely';

interface UserTable {
  readonly id: Generated<number>;
  readonly email: string;
  readonly active: boolean;
}

export class UserService {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  get #tables() {
    return this.#database.queries.$extendTables<{ users: UserTable }>();
  }

  list(page: PageRequest, { sort }: ListUsersParams): Promise<Page<User>> {
    const users = this.#tables.selectFrom('users').selectAll();

    return this.#database.page(users.orderBy(...sorted(sort)).orderBy('id'), page);
  }

  async find(id: number): Promise<User> {
    return found(await this.#tables.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirst());
  }

  create({ email }: CreateUserParams): Promise<User> {
    return this.#database.transaction(async () => {
      if (await this.#tables.selectFrom('users').select('id').where('email', '=', email).executeTakeFirst()) {
        throw new TakenError('email');
      }

      return this.find(
        await this.#database.insertedId(this.#tables.insertInto('users').values({ email, active: true })),
      );
    });
  }

  deactivate(id: number): Promise<User> {
    return this.#database.transaction(async () => {
      const { active } = deactivated(found(await this.#database.hold(this.#tables, 'users', id)));

      await this.#tables.updateTable('users').set({ active }).where('id', '=', id).execute();

      return this.find(id);
    });
  }
}
```

Orbel adds five functions to Kysely:

| Function                             | What it does                                                                                |
| ------------------------------------ | ------------------------------------------------------------------------------------------- |
| `found(row)`                         | Gives the row, or throws a `NotFoundError`, which answers `404`; a second argument says why |
| `sorted('-name')`                    | Gives the column and the direction of a sort, for `orderBy`                                 |
| `database.page(rows, page)`          | Reads one page of a query, and counts all its rows                                          |
| `database.insertedId(insertion)`     | Stores a row and gives the id that its table numbered, on MySQL too, without `RETURNING`    |
| `database.hold(tables, 'users', id)` | Holds a row until the end of the transaction, and gives it as it is stored                  |

- Keep `#tables` a getter: inside `database.transaction`, it gives the queries of this transaction.
- A rule of the model, such as `deactivated`, is a function that takes a row and gives the new one, or throws a
  `RefusedError`. Of two requests at once, `hold` makes the second read what the first one stored.
- Name each column in `values` and in `set`: a field that you did not expect is then never stored. `set` needs one column at
  least, so a `PATCH` writes the stored row with the fields sent: `orbel make resource` writes this code.
- A `TakenError` answers `422` with the field. Two requests may still take a value at once: the database refuses the second,
  which answers `409`. Give the column a `UNIQUE` index.
- Give an id a `BIGINT` with PostgreSQL. An `INTEGER` column refuses an id larger than it holds, and the request answers `500`
  in place of `404`.
- End each sort with the id, so that two pages never overlap.
- Write the list of the tables in `$extendTables` itself: an `interface` that lists them does not compile there.

The tables come from the `.sql` files of `database/migrations/`.

The files are applied in the order of their names, each in a transaction, by one process at a time: the others wait for
a minute at most, then fail. PostgreSQL refuses a transaction to some statements, such as the one that adds an index
while the API goes on writing. Put each alone in its file, as PostgreSQL makes one transaction of several statements,
under this first line, in place of the one that Orbel writes:

```sql
-- orbel:no-transaction
CREATE INDEX CONCURRENTLY orders_customer_id ON orders (customer_id);
```

Such a file gives up after 5 seconds when others use its table, as any migration does. Only `CREATE INDEX CONCURRENTLY`,
`DROP INDEX CONCURRENTLY` and `REINDEX INDEX CONCURRENTLY`, or `TABLE`, written this way at the start of the file or after `--` comments, wait
for the transactions that started before them, for as long as these last: the API reads and writes meanwhile. When it fails, PostgreSQL keeps an index that is not valid: `DROP INDEX CONCURRENTLY orders_customer_id` before you
migrate again. SQLite ignores this line. A `statement_timeout` given to the role stops the migrations too: apply them with
another role.

`page` counts the rows of its list for each page, then the database reads every row that comes before the page. On a large table,
filter and sort by columns that have an index, put a `throttle` on the route, or read the list on
[the replica](#reading-a-replica), whose connections are its own.

A query may read several tables, and choose its columns:

```ts
const waiting = await this.#database.queries
  .$extendTables<{ orders: StoredOrder; customers: Customer }>()
  .selectFrom('orders')
  .innerJoin('customers', 'customers.id', 'orders.customer_id')
  .select(['orders.id', 'customers.name'])
  .where('orders.status', '=', 'placed')
  .limit(50)
  .execute();
```

A query of Kysely reads and writes the same values on every database:

| Column                                              | What it gives                                                            | What it takes                             |
| --------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------- |
| `BOOLEAN`                                           | A boolean                                                                | A boolean                                 |
| `BIGINT`, and a `count`                             | A number, or its text beyond `Number.MAX_SAFE_INTEGER`                   | A number                                  |
| `TIMESTAMPTZ`, `TIMESTAMP`, and `DATETIME` of MySQL | A text in UTC, to the millisecond: `2026-12-27T10:11:12.345Z`            | A `Date`: MySQL refuses a text with a `Z` |
| `TEXT` for a time, in SQLite                        | The text that is stored                                                  | A `Date`, stored as that text             |
| `DATE`                                              | A text: `2026-12-27`                                                     | The same text                             |
| `JSON`                                              | The list or the object                                                   | `JSON.stringify(value)`                   |
| `DECIMAL`                                           | A text, and a number with SQLite: keep an amount in cents, in a `BIGINT` | A number or a text                        |

SQLite knows a boolean and a JSON by the type of the column, `BOOLEAN` or `JSON`, and throws for an integer that JavaScript
would round. A write that a constraint refuses throws a `ConflictError`, which answers `409`.

`database.transaction(async () => { ... })` keeps several writes, or none. The queries awaited inside are part of it, those of
another service too, without a parameter to pass along.

| `DATABASE_URL`                                | For                                                              |
| --------------------------------------------- | ---------------------------------------------------------------- |
| `sqlite:storage/database.sqlite`, the default | Development, tests, and an API on one machine that writes little |
| `postgres://user:password@host:5432/name`     | Production: `npm install pg`, and `new App(config, [postgres])`  |
| `mysql://user:password@host:3306/name`        | Production: `npm install mysql2`, and `new App(config, [mysql])` |

A request waits up to `DATABASE_ACQUIRE_TIMEOUT` seconds for a connection, 5 by default, and `DATABASE_TIMEOUT` for the
answer of a query, 30 by default, then answers `503`. A transaction that waits as long between two queries is cut too. A
query goes on after its client left, until it ends or its time is over: keep `DATABASE_TIMEOUT` low on a public API.

- MySQL limits the time of its `SELECT` alone. A write that lasts is answered `503` 2 seconds after the limit, and may be
  stored after that: read what is stored before you send it again.
- SQLite has the first limit alone: a query or a transaction holds its only connection for as long as it lasts.
- PgBouncer refuses the two limits, that `pg` sends when it connects, unless its setting `ignore_startup_parameters` names
  `statement_timeout` and `idle_in_transaction_session_timeout`. On one that you cannot set, end `DATABASE_URL` with
  `?statement_timeout=&idle_in_transaction_session_timeout=`, which sends neither. Either way, give the limits to the role:
  `ALTER ROLE shop SET statement_timeout = '30s'`.

When another server takes over from the one of `DATABASE_URL`, the writes answer `503` while the old one only reads, and a
refused write has its connections replaced. The address must lead to the new one: a name, or a proxy. `/ready` stays
`200`, as the API still reads, and says `"database": "read_only"`; a line of the log warns of each change. A limit that counts with
`DatabaseCounter` writes: its routes answer `503` too, so keep it for the few that need it. On MySQL, a user with the right
`CONNECTION_ADMIN`, or `READ_ONLY ADMIN` on MariaDB, still writes on a server in `read_only`: give the API a user without it.

An error of the database is a [line of the log](#the-log) with its code, and with the table and the constraint that
PostgreSQL gives. In debug, the answer shows its message.

- A column of 32 bits, `INTEGER`, takes `z.int32()` in its schema: PostgreSQL refuses a larger number with an error, that
  answers `500`. The generated tables have `BIGINT`, and need nothing.
- The passwords of MySQL 8.4 need TLS: ask for it at the end of `DATABASE_URL`, `?ssl={"rejectUnauthorized":true}`.
  `?allowPublicKeyRetrieval=true` does without, on your own computer only: a network could then read the password.

`orbel migrate` has no such limit, but waits 5 seconds for the lock of a table: run it again when a request held it.

### Using an ORM

An ORM that opens its own connections writes outside of your transactions. `app.database.connection` lends it the one of the
transaction that is open, on PostgreSQL and MySQL. With Objection, in a service that gets `app.database`, a
`Database` of `@orbel/framework/database`:

```ts
import knex from 'knex';
import { DBError, Model } from 'objection';
import type { PoolClient } from 'pg';

const orm = knex({ client: 'pg' }); // no address: it only builds the queries

class Order extends Model {
  static override readonly tableName = 'orders';
  declare readonly id: number;
  declare readonly total: number;
}

async function insertOrder(client: PoolClient, order: NewOrder): Promise<void> {
  try {
    await Order.query(orm)
      .onBuildKnex((query) => void query.connection(client))
      .insert(order);
  } catch (error) {
    throw error instanceof DBError ? new Error('The order was not added.', { cause: error.nativeError }) : error;
  }
}

await this.#database.transaction(() => this.#database.connection((client: PoolClient) => insertOrder(client, order)));
```

On MySQL, the connection is a `PoolConnection` of `mysql2`, and the client of Knex is `mysql2`. The queries that Objection
starts for the relations, such as those of `withGraphFetched`, need the connection too: call `onBuildKnex` in the `onBuild`
of the `context` of the query, which they share.

- `orbel check` compiles the declarations of the ORM too, with `skipLibCheck: false`. Those of Objection 4.4 pass; those of
  Drizzle, 0.45.4 and 1.0.0-rc.6, of MikroORM 7.2 and of Sequelize 6.37 do not.
- The fields of a model in the file of a service are `readonly`, as every field there: `orbel check` refuses the others.
  In a file of its own, they may change.
- Orbel looks for the error of the driver in the `cause` of the one it gets. An ORM that keeps it elsewhere, as Objection
  does in `nativeError`, answers `500` to a duplicate, unless you give that error as the cause.
- An idempotent route has a transaction already: call `connection` alone in it. Without a transaction, or on SQLite, it
  throws.
- Await every query inside the work: the connection is refused after it.
- Orbel starts and ends the transaction. `db.transaction` of the ORM is a part of it, a savepoint: when it fails, what it
  wrote is undone alone. It takes no level of isolation. On MySQL, a statement such as
  `CREATE TABLE` ends it too, and nothing refuses that one.
- A duplicate leaves `connection` as a `ConflictError`, which answers `409`, and an outage answers `503`. To give either
  another meaning, catch it around `connection`.
- The ORM converts the values itself: `pg` gives it a `BIGINT` as a text, for instance.
- Any other error stays the one of the ORM. Its message may hold the values of the query: the log leaves it out, and so
  must what you write yourself.
- An ORM belongs to the storage of a domain. In a flat one, import it in the service, in a file that the service calls, such
  as `user.table.ts`, or in the model when the mapping only declares. In layers, import it in `infrastructure/`
  alone, not even in the service of the domain.
- `orbel check` refuses an ORM everywhere else but in `tests/`. A domain is in layers as soon as it has a folder `domain/`,
  `application/`, `infrastructure/` or `interfaces/`.

### Reading a replica

`DATABASE_READ_URL`, optional, names a replica of the database, on a server of the same kind. `database.replica` has
the `queries` and the `page` of the database, and reads there:

```ts
const { replica } = this.#database;
const orders = replica.queries.$extendTables<{ orders: OrderTable }>().selectFrom('orders').selectAll();
const page = await replica.page(orders.orderBy('id'), { number: 1, size: 20 });
```

- Nothing else reads the replica: neither the other queries, nor the sessions, the counters and the idempotent routes.
  It is late by a moment, so choose what may be a little old, such as a report, never what a client has just written.
- Without the setting, `database.replica` reads the database itself: the code stays the same on your computer.
- Inside a transaction, that of an idempotent route included, it reads in the transaction.
- It refuses to write by the queries of Kysely. It cannot see a write inside a statement of `sql`, nor
  in a query that `compile()` or `withoutPlugins()` gave: the server of the replica refuses that one, but nobody does
  without a replica or inside a transaction.
- The replica has as many connections as `DATABASE_MAX_CONNECTIONS`, and the same time to answer. While it is down, the
  routes that read it answer `503`, the others go on, and `/ready` stays `200`.
- Do not reach the replica and the database through the same database of PgBouncer in transaction mode: it would share
  their connections, and the read-only ones with them.

## Two clients at once

`database.hold` keeps a row for the transaction, while a rule decides: of two requests, the second reads what the first
stored. `If-Match` says which version the client read, and a write that does not check it refuses it with a `412`:

```ts
// A flat domain: the tag of a row is the one of its GET.
this.#service.update(params.id, body, precondition.on(UserResponse));

// A domain in layers: the version is a value, and the domain refuses another one with an error of its own.
this.#orders.pay.run(params.id, precondition.expected(Number));
```

`expected` gives `undefined` without `If-Match`, and for `If-Match: *`, which any version matches.

## A request sent twice

A client that got no answer sends its request again. With `.idempotent()`, the same `Idempotency-Key` gets the same answer,
and the write happens once, even after a crash: the answer is kept in the transaction of the write.

```bash
npx orbel make migration idempotency
npx orbel migrate
```

- Without this table, the API does not start, and says so.
- A key belongs to the `account` of the session, or else to the `Authorization` of the request. **Without either, all the
  clients share the keys**: a client that guesses the key of another one, and sends the same request, reads its answer. Require a session, or have the
  clients send random keys, such as UUIDs.
- The handler runs in a transaction: call no slow service in it.
- **Prefer PostgreSQL.** SQLite has one connection for the process: while an idempotent handler runs, every other query
  waits. That is right for the tests and for a small API, and too slow for one that takes payments.

## Background jobs

A job is work that a request leaves for later, such as an email. It is stored in the same transaction as the row that needs
it: both are kept, or none. A worker then runs it, in another process.

```bash
npx orbel make migration jobs
npx orbel migrate
```

A job is a name and the schema of its payload, in a file of its own:

```ts
// src/orders/receipt.job.ts
import { job } from '@orbel/framework/jobs';

export const receiptJob = job('orders.send_receipt', z.object({ number: z.int() }));
```

The service gets what enqueues it, a `Jobs<typeof receiptJob>`, as it gets the database:
`new OrderService(app.database, app.queue(receiptJob))`. It enqueues in its transaction:

```ts
await this.#database.transaction(async () => {
  const number = await this.#database.insertedId(this.#tables.insertInto('orders').values({ email: params.email }));

  await this.#jobs.enqueue('orders.send_receipt', { number }, { key: `order:${String(number)}` });
});
```

What does the job is a handler. Those of a domain are in one file, that Orbel finds beside the routes:

```ts
// src/orders/order.jobs.ts
export function ordersJobs(app: App): JobList {
  const orders = new OrderService(app.database, app.queue(receiptJob));

  return [receiptJob.handle(({ number }, { id }) => orders.sendReceipt(number, id))];
}
```

```bash
npx orbel jobs work
```

A worker runs one job at a time, beside the server and never inside it: start several to go faster. Without one, the jobs
wait in their table.

A handler calls the service, and never the database. **A job may run twice**, when a process stops right after the work:
give its `id`, the same each time, to the API that you call, or store it under a unique constraint.

A handler whose effect is in the database may end its job in the same transaction, with `job.complete`. That effect is then
kept once, even when the job runs twice:

```ts
receiptJob.handle(async ({ number }, job) => {
  await orders.sendReceipt(number, job.id);
  await job.complete(() => orders.markReceiptSent(number));
});
```

Call the other APIs before `job.complete`, never inside, where they would hold the locks of the database. Call it once in an
attempt, and out of any transaction, since it opens its own. When the lease ended, it throws and the effect does not take
place. When the effect fails, both are undone and the attempt has failed.

In a domain in layers, both files are in `infrastructure/`. The use case knows a port of `domain/`, such as `Receipts`,
whose adapter gets the `Jobs` and enqueues; the handler calls a use case. `order.module.ts` binds them, and exports
`ordersJobs`.

Three commands show the jobs, and what to do with those that failed for good:

| Command                      | What it does                                                                                                          |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `npx orbel jobs status`      | Counts the jobs, says how long the oldest late one has waited, lists workers, regular and undeclared jobs, and errors |
| `npx orbel jobs retry <id>`  | Runs a failed job again, with all of its attempts and without its `expiresAt`                                         |
| `npx orbel jobs delete <id>` | Deletes a failed job, whose key is then free                                                                          |

An age that grows says that the workers are stopped, or too few. With `--json`, `oldest_late_ms` holds it, for what watches
your servers. A worker that is `late` crashed, or does not reach the database. The jobs that are `undeclared` have no handler
in the code that runs the command: see [below](#a-job-that-changes).

In a test, `runJobs` runs the jobs that are due, without a worker, and gives how many. It throws for one that fails:

```ts
import { runJobs, testClient } from '@orbel/framework/testing';

const calls = await testClient(api);

await calls.post('/v1/orders', order);
assert.equal(await runJobs(calls.app), 1);
```

`enqueue` answers the `id` of the job, its `state` and whether it was `created`. Without a transaction, the job is stored
alone.

| Option        | What it says                                                                        | By default             |
| ------------- | ----------------------------------------------------------------------------------- | ---------------------- |
| `at`          | When the job may start, a `Date`. `enqueueAt(name, payload, time)` is the short way | Now                    |
| `key`         | One job for each key of a name: 1 to 200 letters, digits and `. _ : / -`            | None                   |
| `priority`    | `high`, `normal` or `low`                                                           | `normal`               |
| `maxAttempts` | How many times the job is tried                                                     | `JOB_MAX_ATTEMPTS`, 10 |
| `retryWait`   | The seconds before the second attempt, 1 to 3600                                    | 30                     |
| `lease`       | The seconds that an attempt may last before another process takes the job           | `JOB_LEASE`, 300       |
| `expiresAt`   | When the job is of no use any more, a `Date` after `at`                             | Never                  |

- A job has one handler. The API does not start when a service enqueues one that has none, nor when it has two. Several
  services, and several versions of the API, may enqueue the same job.
- With a key that is taken, `enqueue` changes nothing and gives the job that has it, with `created: false`. A key is taken
  for as long as its job is kept, while it runs and after it failed too.
- `jobs.cancel(name, key)` deletes a job that did not start, and `jobs.reschedule(name, key, time)` moves it. They answer
  `cancelled` or `rescheduled`, or else why not: `running`, `failed`, `not_found`, and `expires_first` for a time that is
  not before `expiresAt`.
- The payload is an object that JSON can hold, of 65535 bytes at most: give an id rather than a whole row. One that does not
  follow its schema is refused by an error, before any write, which answers `500`: it is a fault of the code. The error
  names the wrong fields and never their values.
- The row keeps the payload as you gave it, with the fields that the schema does not know: put no secret in it.
- A handler that throws is tried again after 30 seconds, then 1 minute, 2 minutes, up to one hour. After its last attempt,
  the job stays in the table as `failed`, with the message of the error in `last_error`. That message may hold what a client
  sent: write yours without it. `orbel jobs status` shows it.
- A worker holds a job for its `lease`, and does not renew it. After a crash, another one runs the job again at the end of
  the lease; a job that lasts longer than its lease may run twice at once. Give a long job a longer `lease`.
- The worker takes the `high` jobs first, then the oldest. Between several workers, a job may start before an older one of
  its priority.
- On `SIGTERM`, the worker takes no other job and gives the one in progress `SHUTDOWN_TIMEOUT` seconds. If it is cut there,
  the process exits with the code 1, and the job runs again at the end of its lease.
- While the database does not answer, the worker asks again every second. When the work of a job is done, it only writes its
  end again.
- `JOB_POLL_INTERVAL`, 250 by default, is how many milliseconds a worker without a job sleeps at most.
- On SQLite, the workers and the API run on the same machine.
- Use `database.transaction`: Orbel does not see a transaction that Kysely or an ORM opened by itself.
- The time is the one of the database, so that several servers agree.

### A job that changes

During a deployment, the workers of two releases run at once. A worker takes only the jobs that have a handler in its code. It
leaves the others as they are, without an attempt nor an error, to a worker of the other release: a new job needs no
care, even with `maxAttempts: 1`.

- To remove a job, or to change its name, first deploy a release that enqueues it no more and keeps its handler, without
  its `schedule`. Remove the handler in a later one, once none of them waits.
- A job that lost its handler waits without end, holds its key, and is late: `npx orbel jobs status` lists its name as
  `undeclared`, with how many wait. Nothing deletes it by itself. A migration does:
  `DELETE FROM orbel_jobs WHERE name = 'orders.send_receipt';`.
- During a deployment, the command that runs in the old code lists the new jobs as `undeclared` too.
- To change the schema of a payload, take both forms in the new one, such as with an optional field, when the old handler can
  read what the new code enqueues. Otherwise, give the job a new name: under the old one, an old worker would take
  it, and fail.
- The workers pass over the undeclared jobs that wait before theirs. Thousands of them cost some milliseconds at each look; delete
  those that no release will take.

### Regular jobs

A job may run at set times, such as each night. Its payload is a `ScheduledRun`, the time planned, and its schedule stands
beside its handler:

```ts
// src/orders/cancel-unpaid.job.ts
import { job, ScheduledRun } from '@orbel/framework/jobs';

export const cancelUnpaidJob = job('orders.cancel_unpaid', ScheduledRun);

// src/orders/order.jobs.ts
export function ordersJobs(app: App): JobList {
  const orders = new OrderService(app.database);

  return [
    cancelUnpaidJob.handle(({ scheduled_at: time }) => orders.cancelUnpaid(new Date(time))),
    schedule(cancelUnpaidJob, '0 3 * * *', { timeZone: 'Europe/Paris' }),
  ];
}
```

The tables are those of the other jobs. `npx orbel jobs work` records each run,
once whatever the number of workers, then does it as any job: it may be tried again, and **may run twice**. Without a worker,
nothing is recorded.

The five fields are the minute, the hour, the day of the month, the month and the day of the week, where `0` is Sunday:

| Expression        | When it runs                                                |
| ----------------- | ----------------------------------------------------------- |
| `*/15 * * * *`    | Every 15 minutes                                            |
| `0 3 * * *`       | Each day at 3:00                                            |
| `30 8-18 * * 1-5` | At half past each hour from 8:30 to 18:30, Monday to Friday |
| `0 0 1,15 * *`    | The 1st and the 15th of each month, at midnight             |
| `0 0 1 * 1`       | The 1st of each month, and each Monday too                  |

There are no names, such as `MON`, no `@daily` and no seconds.

| Option                                          | What it says                                                         | By default         |
| ----------------------------------------------- | -------------------------------------------------------------------- | ------------------ |
| `timeZone`                                      | The clocks that the expression reads: a name such as `Europe/Paris`  | `UTC`              |
| `missed`                                        | What becomes of the runs that were missed: `once` for all, or `skip` | `once`             |
| `priority`, `maxAttempts`, `retryWait`, `lease` | The options of each job that it records                              | Those of `enqueue` |

- A run is missed when no worker recorded it within a minute of its time: none was running, or each was busy. `once` runs the
  job one time, for the last time planned, however many were missed. `skip` waits for the next time, and the log says it.
- When the clocks change, an hour that is skipped runs as soon as they have moved, and one that comes twice runs the first
  time. When the hour field begins with `*`, nothing runs for a skipped hour, and a double one runs both times.
- The API and the worker do not start with a wrong expression, one that never comes such as `0 0 30 2 *`, an unknown time
  zone, a job without a handler, or two schedules for a job.
- A run that lasts longer than the time between two may run beside the next one, when several workers are free. A job that
  runs often and fails leaves many jobs that wait: give it `maxAttempts: 1`.
- To change an expression, change the code. The next time is then the first one from now. While two releases run, the
  schedules of the last worker started are kept. When an old worker comes back during a deployment, the new release takes
  its schedules back about 10 seconds after that worker stops. After a crash, it takes 30 seconds more, and the `lease` of
  the job that was running. A run planned in between is lost.
- To remove a schedule, delete its line, and its row in a migration:
  `DELETE FROM orbel_job_schedules WHERE name = 'orders.cancel_unpaid';`. Without a worker that declares it, the row runs
  nothing.
- `npx orbel jobs status` lists the regular jobs, with their next time. One that is `late` for more than a minute has no
  worker free, or no code that declares it any more: it is worth an alert, by `schedules` of `--json`.

In a test, enqueue the job yourself, with the time that you want:

```ts
await calls.app.queue(cancelUnpaidJob).enqueue('orders.cancel_unpaid', { scheduled_at: Date.now() });
assert.equal(await runJobs(calls.app), 1);
```

## Sessions

```ts
const Account = z.object({ name: z.string() });
const sessions = app.sessions(Account);

route
  .get('/me')
  .requireSession(sessions)
  .returns(Account)
  .handle(({ session }) => session.values);
```

`await sessions.start(String(user.id), { name: user.name })` signs a client in and gives its `token`, for
`Authorization: Bearer`. The first argument is the `account`, that names the user for ever. `SESSION_COOKIE=true` also
takes the cookie of a browser, with `X-CSRF-Token` on a write.

## Work that ends later, and clients that leave

`accepted(job, { location, retryAfter })` answers `202` for work that goes on. For work inside the request, give
`request.signal` to what takes time: it aborts once the client has left, and once `SHUTDOWN_TIMEOUT` is over.

```ts
.handle(async ({ request }) => ratesOf(await fetch(url, { signal: request.signal })))
```

On `SIGTERM`, the server takes no new connection and lets the requests in flight finish, for up to `SHUTDOWN_TIMEOUT`
seconds. It does the same for an error that nobody caught, which it logs, then exits with the code 1. The database has 2
seconds more to close its connections: give the process at least `SHUTDOWN_TIMEOUT` + 3 seconds before it is killed.

## Tests

```ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { answerOf, testClient } from '@orbel/framework/testing';

test('a product is created', async () => {
  const calls = await testClient(api);
  const response = await calls.post('/v1/products', { name: 'Lamp', price: 35.5 });

  assert.equal(response.headers.get('Location'), '/v1/products/1');
  assert.equal((await answerOf(response, ProductResponse)).name, 'Lamp');
});
```

`testClient(api)`, with the `api` of `bootstrap/app.ts`, gives each test an API of its own with the domains of `src/`, without a server: a database in memory with its migrations, an empty cache
and empty uploads. With `DATABASE_URL` on PostgreSQL or MySQL, create once a second database, such as `shop_test` beside `shop`: each test erases its tables and applies the migrations again. A name without `_test` at its end is refused. `calls.request('OPTIONS', '/v1/products')` sends any method.

## The log

Orbel writes each line of the log, in JSON, on the standard error. All its lines have the same members, whatever wrote
them, and none holds what a client sent: neither an address, nor a body, nor the text of an error.

```ts
app.logger.info('order paid', { order_id: order.id });
app.logger.warn('the payment provider is slow', { provider: 'payments_api', waited_ms: 1800 });
app.logger.error('the receipt was not sent', { error, order_id: order.id });
```

- The message is a fixed sentence, and what changes goes in the fields: a text, a number, a boolean or `null` each, and at most
  20 of them. TypeScript refuses an object, a list or a date.
- An `error` gives its type, its code, its places in the code and its causes. Its text is left out, as it often holds a
  value: a class such as `class CardMissing extends Error {}` says more than `Error`.
- A field whose name or value looks like a secret, an email, an address or a phone number is left out, and the line is still
  written. Nine digits in a text look like a phone number: give the number of an order as a number. No filter knows the
  name of a person: never write one.
- A line written during a request has its `request_id`, which the client reads in `X-Request-Id`, and its `route`, such as
  `/v1/orders/{id}`: `unmatched` for an address that no route has.
- `origin` says where to look first when a line is an error: `product`, your code; `orbel`, the framework; `unknown`, when the
  database, the network or a wrong argument may be the cause.
- `APP_DEBUG=true`, on your own computer, shows each event in another form on the standard error, in place of its line. The
  text of the errors is there, with the reason for which a field is left out:

  ```text
  14:55:32 ERROR internal error  GET /v1/customers/{id} 500 3.1 ms
    CardMissing: No card for ada@example.com
      src/customers/customer.service.ts:48:13
  ```

- `LOG_LEVEL` is the lowest level written: `debug`, `info`, `warning` or `error`. `ACCESS_LOG_LEVEL=info` shows a line for
  each request when `LOG_LEVEL` is `info`.
- Another destination takes each line, whole, in `src/main.ts`:
  `run(api({ ...loadConfig(), writeLog: (line) => collector.push(line) }), import.meta.dirname)`. It gets the lines in debug too. When it throws, the line goes to the standard error.
- An `X-Request-Id` that the client sends is kept when it is a UUID or 32 hexadecimal characters: another one is replaced.

A service imports nothing of Orbel: it asks for what it needs, and `app.logger` fits.

```ts
export interface Alerts {
  readonly warn: (message: string) => void;
}
```

## Going online

- `APP_ENV=production`, `APP_HOSTS` with the names of the API, and `TRUSTED_PROXIES` when a proxy is in front of it.
  Without `APP_HOSTS`, `request.url` holds any host that a client names: never build a link from it.
- A proxy in front of the API gives it TLS, and holds the answers of the slow clients, as nginx does by default: without
  one, each answer stays in the memory of the API until its client read it, for `WRITE_TIMEOUT` seconds at most. Limit
  there the connections of each client, and keep the pages of your lists short.
- The API compresses its answers itself: leave the compression of the proxy off for it. With nginx, that is `gzip off;`
  in the `location` of the API. A proxy or a CDN that compresses JSON does it to the answers under 1 KB: their `ETag`
  becomes weak, `W/"..."`, and the `If-Match` that sends it back is answered `412`.
- `GET /health` says that the process answers, and `GET /ready` that its database does, with
  the tables that Orbel itself needs there. Add what else the API needs:

  ```ts
  app.checks(async () => {
    await queue.ping();
  });
  ```

  `/ready` waits 5 seconds for all of it, then answers `503`. The probes that come together share one check. Keep it for
  your load balancer: a client has no use for it.

- The server refuses new connections as soon as it is asked to stop. An orchestrator that sends them for a moment longer,
  as Kubernetes does, waits before the signal: `preStop` with `sleep: { seconds: 5 }`, and a
  `terminationGracePeriodSeconds` of these 5 seconds, `SHUTDOWN_TIMEOUT` and 3 more.

- Two messages of [the log](#the-log) are worth an alert: `internal error`, a bug, and `outage`, a service that does not
  answer. Both have the `status` and the `request_id` of the answer, and the `error` with its causes. An `outage` of the
  database adds the field `database`: `primary`, or `replica` for the one of `DATABASE_READ_URL`.
- `throttle` counts in the memory of the process: with several instances, give it a `counter` that they share, one for
  each limit. `new DatabaseCounter(app.database, 'sign-in')` counts in the table `counters`, which a migration creates,
  and writes a row for each request: keep it for the limits that must be exact, behind a wider one in memory. A request that it does not count within 5 seconds answers `503`: a store that is down lifts no limit.
  `/ready` does not know a store other than the database. Its ping in `app.checks` takes every instance out of the balancer at once when it is
  down, with the routes that need no counter.
- The sessions are files of `CACHE_PATH`, on one machine: with several, `app.sessionStore(new DatabaseSessions(app.database))`, before `app.version`, keeps them in the table `sessions`, which a migration creates.
- `run` deletes the expired sessions, counts, keys and entries of the cache every hour. `npx orbel cache prune` does it from
  cron.
- `READ_HEADER_TIMEOUT`, `READ_TIMEOUT`, `WRITE_TIMEOUT` and `IDLE_TIMEOUT` cut the slow clients.
- `node --enable-source-maps` shows the TypeScript of Orbel in a stack.

What Orbel leaves out, and why, is in [ARCHITECTURE.md](../ARCHITECTURE.md#what-orbel-does-not-do-and-why).
