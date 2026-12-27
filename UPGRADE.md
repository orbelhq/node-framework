# Upgrade guide

Each version that requires a change in your code has a section here, newest first. `CHANGELOG.md` lists everything else.

## From 1 to 2

### The folder `interfaces/`

A project whose domains are flat changes nothing here. For each domain in layers, such as `src/orders/`:

1. Rename the folder: `git mv src/orders/http src/orders/interfaces`.
2. Change `./http/` to `./interfaces/` in the imports of `order.module.ts`, and the paths of the tests that import this folder.
3. Run `npx orbel check`: it names each folder and import that keeps the old name.

The paths of the API and its answers stay the same.

### The log

Each line has the members of the format that every Orbel version shares, and holds nothing that a client sent. Change what
reads the lines, such as your alerts and your searches:

| In 1                                                 | In 2                                                                                                              |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `"level":"warn"`                                     | `"level":"warning"`                                                                                               |
| `"message":"request"`                                | `"message":"request served"`                                                                                      |
| `path`                                               | `route`, such as `/v1/orders/{id}`                                                                                |
| `error.name`, `error.message`, `error.stack`         | `error.type`, `error.code`, `error.places`                                                                        |
| `job`, `attempt`, `database` and the fields you gave | The same names, in `fields`                                                                                       |
| `id` of a job                                        | `fields.job_id`                                                                                                   |
| `reason` of `job failed for good`                    | `error`, or `fields.reason` when no attempt was left to run; `last_error` keeps the text in the table of the jobs |
| `url` of `serving`                                   | `fields.port`                                                                                                     |

The messages `internal error` and `outage` stay the same. With `APP_DEBUG=true`, the standard error shows the text of the
errors and the address of the server, in a form for a developer and not in JSON.

1. Write `warning` for `warn` in `LOG_LEVEL` and `ACCESS_LOG_LEVEL`: the API does not start with `warn`.
2. Replace `app.config.logger` by `app.logger`. Its methods are still `debug`, `info`, `warn` and `error`. A field is a
   text, a number, a boolean or `null`: give the members of an object one by one.
3. Replace `{ ...loadConfig(), logger }` by `{ ...loadConfig(), writeLog: (line) => ... }`, which receives each line. For
   another level than the one of `LOG_LEVEL`, as `new Logger('error')` in a test, give `logLevel: 'error'`.
4. Give a class to the errors whose text you searched for: `class CardMissing extends Error {}`.
5. A client or a proxy that sends its own `X-Request-Id` sends a UUID or 32 hexadecimal characters: another one is replaced.

### The names of Orbel's own use

Three entries of the package no longer export what only Orbel uses. The guide never showed these names, and TypeScript
says where one is missing:

| Entry       | Gone                                                                                                        | Instead                                                                                 |
| ----------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `/database` | `findMigration`, `nextMigration`, `writeMigration`, `migrationsFolder`, `migrationLockTimeout`, `Migration` | `npx orbel make migration` and `npx orbel migrate`                                      |
| `/database` | `deleteExpiredRows`                                                                                         | `app.prune()`, or `npx orbel cache prune`                                               |
| `/database` | `cutWhenSilent`, `lockForUpdate`, `outagesOf`, `upsertOnConflict`, `Renewal`, `LentWork`, `Origin`          | Your own function, in a driver that you wrote: `DatabaseDriver` says what each one does |
| `/jobs`     | `JobRegistry`, `jobsTables`                                                                                 | `app.queue`, `app.jobs`, `npx orbel make migration jobs`                                |
| `/jobs`     | `JobBoard` as a value                                                                                       | `app.board()`: the type stays                                                           |
| `/eslint`   | `detour`, `runtimeImports`, `runtimeModules`                                                                | `limits` and `project`, which hold them                                                 |

`Loan` stays as a type, for a driver that lends its connection.

### The seeds

A project that only writes `database/seeds/` changes nothing. A test that builds a `Seeder` gives it the database:
`Seeder.run(app.database, seeds)`, in place of `Seeder.run(app.storage, seeds)`.

### The values of the queries

`storage.queries` and `app.database.queries` read the same values on every database. The tables of models, and the
connection lent to an ORM, read what they did.

| Column                                              | In 1                                               | In 2                                               |
| --------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------- |
| `BOOLEAN` of SQLite and MySQL                       | `0` or `1`                                         | `false` or `true`                                  |
| `BIGINT` and `count` of PostgreSQL                  | `'42'`                                             | `42`, or its text beyond `Number.MAX_SAFE_INTEGER` |
| `TIMESTAMPTZ`, `TIMESTAMP`, and `DATETIME` of MySQL | The text of the database: `2026-12-27 10:11:12+00` | `2026-12-27T10:11:12.000Z`                         |
| `JSON` of SQLite and MariaDB                        | A text                                             | The list or the object                             |

1. Remove the conversions of these values from your queries: `JSON.parse(row.tags)` and `row.paid === 1`. `Number(row.total)`
   may stay.
2. Give a `Date` to write or compare a time. The text of a time still works where it did.
3. Replace a `catch` that reads the code of the driver for a duplicate, such as `23505`, by `error instanceof ConflictError`,
   of `@orbel/framework/data`. The error of the driver is its `cause`.

A driver of your own gives these values from its `dialect`, and takes a `Date`.

## From 1.9 to 1.10

Nothing to change in most projects. Look at these:

- A job whose handler was removed waits, where it failed after its last attempt before. `orbel jobs status` lists it as
  `undeclared`, and an alert on `failed` no longer sees it: watch `undeclared` or `oldest_late_ms` of `--json`. The guide
  says how to [remove a job](docs/guide.md#a-job-that-changes).
- The workers of 1.8 and 1.9 still take the jobs that they do not know. The deployment of 1.10 itself is thus as before, and the
  next ones are safe.
- `new JobBoard(database)`, that the guide never showed, needs the names of the jobs too: call `app.board()` instead.

## From 1.7 to 1.8

Nothing to change in most projects. Look at these:

- `orbel check` refuses the import of an ORM (Drizzle, Prisma, TypeORM, Sequelize, MikroORM, Objection) outside the storage
  of a domain. In layers, move it to `infrastructure/`. In a flat domain, move it to the service, to a file that the
  service calls, or to the model when the mapping only declares. The API itself runs as before.
- `orbel check` refuses the import of Kysely, and of a driver such as `pg`, in the routes, the controller, `http/` and
  `bootstrap/`: move the query to the service, or to `infrastructure/` in layers. A type that an answer needs is one of
  your own.
- `orbel check` refuses `app.storage.table(...)`, a query and a transaction in the same files and in the module of a
  domain, under any name: `const rows = app.storage` changes nothing. Open the table in a service or in an adapter, that
  gets `app.storage`.
- The routes, a controller and the jobs no longer use a class or a function that reads the tables beside the service: call
  it from the service.
- A service gives rows, and neither its table, its storage nor an open query: add the method that its callers need.
- A controller or a module that calls a port of the domain, or its adapter, calls a use case of `application/` instead.
- `bootstrap/app.ts` no longer imports `Storage`, `Table` nor `Database`: `app.storage` gives the storage without it.
- In a domain in layers, a file beside the layers no longer imports `@orbel/framework/data`, `@orbel/framework/database` nor
  Kysely: move it to `infrastructure/`. Its service and its module still name `Storage`, to hand it to an adapter.

## From 1.6 to 1.7

Nothing to change in most projects. Look at these:

- `orbel migrate` fails when another process still applies the migrations after a minute: run it again. It waited without
  end before.

## From 1.5 to 1.6

Nothing to change in most projects. Look at these:

- An API that uses `DatabaseSessions` or `DatabaseCounter` does not start before the migration of its table is applied.

## From 1.3 to 1.4

Nothing to change in the code. Look at these:

- The log says `outage` for a `503` and the other answers of a service that does not work, and keeps `internal error` for
  the `500`: an alert on `internal error` no longer sees a database that is down.
- The log leaves out the message of a database that may hold a value of a client. Its code is
  there, with the table, the column and the constraint that PostgreSQL gives. Your own logger gets such an
  error rebuilt without that message, when it is a field of the record and not inside another one. `app.config.logger` is
  thus no longer the object that you gave, but one that writes to it.
- `run` and `orbel cache prune` now delete the expired rows of the table `sessions`. The first time may last a few minutes
  on a table that never was: the API goes on meanwhile.
- `/ready` answers `503` when a check of `app.checks` takes more than 5 seconds.

## From 1.2 to 1.3

Nothing to change in most projects. Look at these:

- A query longer than 30 seconds, or a transaction that waits as long between two queries, now fails with a `503`. Raise
  `DATABASE_TIMEOUT`, in seconds, for an API that needs more. The migrations have no such limit.
- A handler that reads `request` itself, such as the one of a webhook, gets a `413` beyond 128 KiB: give its route
  `.maxBody(...)`.
- Behind PgBouncer, add `statement_timeout` and `idle_in_transaction_session_timeout` to its `ignore_startup_parameters`
  before you upgrade: without them it refuses the connections, and the API does not start.
  [The guide](docs/guide.md#the-database) says what to do when you cannot.
- `orbel migrate` fails after 5 seconds behind a request that holds a table: run it again.
- With SQLite, a project that bundles its code into one file must keep `@orbel/framework` out of the bundle: the thread
  starts from a file of the package.

## From 1.1 to 1.2

Nothing to change. A generated domain now has the name of its model in each file, `src/users/user.service.ts`. A file named
`src/users/service.ts` keeps its rules. To give a domain the new names, rename its `routes.ts`, `controller.ts`,
`params.ts`, `response.ts`, `service.ts` and `module.ts`, then the imports that name them, in `bootstrap/routes.ts`,
`database/seeds/` and the other domains too:

```bash
git mv src/users/service.ts src/users/user.service.ts
```

`npx orbel check types` lists the imports that are left.

## From 1.0 to 1.1

Nothing to change: `npm run check` still works. `orbel check` has its own steps, so that a project may leave its copy of them:

1. Delete `scripts/guard.sh` and `tests/settings.test.ts`.
2. In `package.json`, write `"check": "orbel check"` and `"test": "orbel check test"`, and remove the scripts `format`, `types`,
   `lint`, `guard` and `audit`.
3. In `.githooks/pre-commit`, write `exec npx orbel check format types lint guard`, and in `.githooks/pre-push`,
   `exec npm run check`.

A step that your project added to its scripts does not run in `orbel check`: keep it in `check`, as
`"check": "orbel check && node --run licenses"`.

## From 0.1.0-alpha.9 to 1.0.0

Nothing to change in the code.

## From 0.1.0-alpha.8 to 0.1.0-alpha.9

Nothing to change.

## From 0.1.0-alpha.7 to 0.1.0-alpha.8

- In a query, `1` and `0` are no longer booleans: a client sends `true` or `false`. Of a repeated key, the last value counts
  and no longer the first one, unless the field is a list.

## From 0.1.0-alpha.6 to 0.1.0-alpha.7

Nothing to change. A test that checks that the `200` of an action has no `ETag` now finds one, when the route
`.returns(versioned(...))`.

## From 0.1.0-alpha.5 to 0.1.0-alpha.6

| Before                                                                  | After                                                                                     |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `If-None-Match` on a write without `.precondition()`                    | It answers `412`: declare `.precondition()`, and check it in the handler                  |
| `./../http/response.ts`, or `globalThis` in a service or a domain       | `npx orbel check` refuses it: write the path without a detour, and name the global itself |
| The table `idempotency_keys` written by hand                            | It still works; `npx orbel make migration idempotency` writes it for a new project        |
| `@orbel/framework/store`                                                | `@orbel/framework/data`                                                                   |
| `new Reply(created(user), ...)`, or a `Reply` in a route that `creates` | `created(user, { location })`, or `Response`                                              |
| `.idempotent().requireSession(sessions)`                                | `.requireSession(sessions).idempotent()`                                                  |
| `versioned(schema, (order) => order.revision)`                          | `(order: Order) => order.revision`: without a type, the version is the field `version`    |
| `new Problem(409, detail, { extensions: { instance } })`                | `new Problem(409, detail, { instance })`                                                  |
| A driver of the project without `columns.longText`                      | The type of a text beyond 64 KB, such as `TEXT` or `MEDIUMTEXT`                           |

- An API with an idempotent route needs its table before it starts: `npx orbel make migration idempotency`, then
  `npx orbel migrate`. A project that has written the migration keeps it.
- A handler of a route with `.precondition()` compares it: `precondition.on`, `precondition.version`, or
  `precondition.expected` when the use case does it. To ignore `If-Match`, remove `.precondition()`: the route then
  answers `412` to it.
- A use case in `application/` that read a file, `process` or another API with `fetch` gets it from its
  `infrastructure`.
- A source file in another folder than `src/`, `bootstrap/`, `bootstrap/middleware/`, `database/` and `tests/` moves into
  one of them.
- `orbel check` runs the scripts of `package.json` with `node --run`: they need no Bun, and one that calls `bun` still works where Bun is installed. A script `pretest` or `posttest` does not run. With `--json`, a step has no `exit_code` any more: `passed` says it.
- The new tests of `orbel make resource` are for `node:test`. To run them, take the scripts of [the skeleton](https://github.com/orbelhq/node/blob/1.x/package.json), and write the tests of `bun:test` again with `node:test` and `node:assert/strict`: `expect(status).toBe(200)` is `assert.equal(status, 200)`.
- The compiler refuses a value in a `Reply` of `204`, and `.idempotent()` behind an authenticator of the project whose
  session has no `account`: remove the value, and give this session an `account`. Those of `app.sessions` have one.
- `app.problems` takes each error once, and a version of an aggregate does not end with `-gzip`: the API does not start, or
  the answer fails, until this changes.
- The lint refuses more: a middleware of `bootstrap/middleware/` that uses the storage or a domain, an import that leaves the
  project, and, in a folder of a layer such as `src/orders/domain/rules/`, what the layer itself may not use.
- A client sends its body in UTF-8, or without a `charset`: any other one answers `415`.
- A test that compares a whole problem document has one member more, `instance`.

## From 0.1.0-alpha.4 to 0.1.0-alpha.5

`app.storage.transaction(async (stored) => { ... })` becomes `app.storage.transaction(async () => { ... })`: the tables
and the services that you already have are part of the transaction, so `stored.table(...)` becomes the table itself and
`stored.queries` becomes `app.storage.queries`.

## From 0.1.0-alpha.3 to 0.1.0-alpha.4

| Before                                           | After                                                                                                                    |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `app.routes`, the list of the routes             | `app.endpoints`                                                                                                          |
| `sessions.start(values)`                         | `sessions.start(account, values)`, where `account` names the user for ever, such as `String(user.id)`                    |
| `createConfig({ sessionStore: store })`          | `app.sessionStore(store)`, before the versions                                                                           |
| `SessionStore.delete` returns nothing            | It tells whether the key was there                                                                                       |
| A JSON body of 1 MB at most                      | 128 KiB, or `.maxBody(1 << 20)` on the route that needs more                                                             |
| A driver of the project without `outageOf`       | `outageOf(error)`: `'busy'`, `'lost'` or `undefined`; `open(url, maxConnections)`                                        |
| `database.queries.withTables<Tables>()`          | `database.queries.$extendTables<Tables>()`, the name that Kysely keeps                                                   |
| `precondition(UserResponse)` in a handler        | `.precondition()` on its route, then `precondition.on(UserResponse)`, typed by `Context<{ precondition: Precondition }>` |
| `Precondition<User>` of `@orbel/framework/store` | `Check<User>`                                                                                                            |
| `routes/api.ts`                                  | `bootstrap/app.ts` for the middlewares, `bootstrap/routes.ts` for the domains of each version and the seeds              |
| `CreateParams`, `UpdateParams`, `ListParams`     | `CreateUserParams`, `UpdateUserParams`, `ListUsersParams`                                                                |
| `id` in the lines of the log                     | `request_id`                                                                                                             |

A client that sends `If-Match` to a write without `.precondition()` now gets `412`. One that reads what is left of its
limit finds it in `RateLimit: "60-per-60s";a=59;w=42`, where `a` was `RateLimit-Remaining` and `w` `RateLimit-Reset`. One
that sent a `PATCH` as `application/merge-patch+json` sends `application/json`.

The sessions that are open end with the upgrade: a session now keeps its account, and an older one has none.
