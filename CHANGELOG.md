# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- `app.logger` writes the lines of the project: `app.logger.warn('the payment provider is slow', { waited_ms: 1800 })`. A
  line written during a request has its id, its trace and its route.
- `APP_DEBUG=true` shows each event to a developer, with the text of the errors and what the log leaves out, in place of the
  lines.
- `origin`, on each line of an error: `product`, `orbel` or `unknown` says where to look first.
- The transaction of an ORM, on the connection that `app.database.connection` lends, is a savepoint of the one of Orbel. It
  was refused.
- A request that is refused before the application, such as a wrong `Host`, has an `X-Request-Id` and a line of the log.
- `app.versions(2)` opens the versions 1 and 2. In each one, a domain answers with its last entry, so that one that does not
  change is written once. `app.pending` and `orbel routes` name an entry whose version is not open.
- The role `webhooks`, `payment.webhooks.ts`, for the routes without a version, that `bootstrap/app.ts` gives to `app.routes`.
- `found`, `sorted`, `database.page`, `database.insertedId` and `database.hold`: what a service needs beside Kysely to answer
  `404`, to sort and page a list, to read the id of a new row, and to hold a row while a rule decides.
- `seeder.database`, for the seeds whose services take the database.

### Changed

- **Breaking:** Orbel finds the domains of `src/`, and `bootstrap/routes.ts` goes. `run` and `orbel` take the folder of the
  domains, `import.meta.dirname`, and `testClient` reads `src/`. The API does not start when a domain would answer nobody.
  `UPGRADE.md` says how to move.
- **Breaking:** `orbel make resource` writes no list and serves the domain from version 1 on, `orbel make api` opens the
  version of a path such as `/v2/products`, and `orbel version new` and `version deprecate` write in `bootstrap/app.ts`.
- **Breaking:** in a domain in layers, the folder `http/` becomes `interfaces/`, for the layer that faces the client as DDD
  names it. `orbel check` refuses a folder `http/` beside the layers: `UPGRADE.md` says how to rename it.
- **Breaking:** the lines of the log follow the format that every Orbel version shares. They hold the route in place of the
  address, and never the text of an error: its type, its code and its places are there. `UPGRADE.md` lists what moved.
- **Breaking:** Orbel always writes the line. `config.logger`, `new Logger(...)` and a logger of the project are replaced by
  `app.logger`, `config.logLevel`, `config.accessLevel` and `config.writeLog`, which receives each line.
- **Breaking:** the queries of Kysely read the same values on SQLite, PostgreSQL, MySQL and MariaDB: booleans, numbers for
  `BIGINT`, times in UTC as the API writes them, and JSON. They take a `Date`. `UPGRADE.md` lists what changes.
- **Breaking:** `orbel make resource` and `orbel make api` write a service that takes `app.database` and queries with Kysely,
  and a model that is a type. A field that a request may leave out is stored and answered as `null`, no longer left out.
- **Breaking:** `new Seeder(...)` and `Seeder.run(...)` take the database, in place of the storage.
- **Breaking:** a value that two requests take at once answers `409` to the second, no longer `422`, and a row is no longer
  validated when it is read.
- **Breaking:** the level `warn` is `warning`, in the lines, in `LOG_LEVEL` and in `ACCESS_LOG_LEVEL`.
- **Breaking:** `/database`, `/jobs` and `/eslint` export only what a project uses, or the author of a driver. `UPGRADE.md` lists
  the names that are gone.
- **Breaking:** an `X-Request-Id` is kept when it is a UUID or 32 hexadecimal characters only.
- **Breaking:** `APP_NAME`, `APP_VERSION` and `APP_ENV` have at most 100 characters, and no control character.

### Removed

- **Breaking:** `app.storage`, with `Storage`, `Table` and their types `Changes`, `Model`, `NewRow`, `Selection` and
  `TableOptions`, `MissingRowError` and `seeder.storage`: a service queries `app.database` with Kysely. `UPGRADE.md` gives each
  call before and after.
- **Breaking:** `toTime` of a `DatabaseDriver`, and `driver` of a `Source` and of `database.replica`.

### Fixed

- A write that a constraint refuses in a query of Kysely answers `409`, and no longer `500`. So does
  one whose error the project or an ORM wrapped, and a database that does not answer is a `503` there too.

## [1.10.0] - 2026-12-26

### Added

- `orbel jobs status` lists the jobs that wait and that no handler does, by name; `--json` gives them in `undeclared`.
- `app.board()` gives what `orbel jobs status` shows.

### Fixed

- A worker leaves the jobs that its code does not declare. During a deployment, a worker of the old release took the jobs that
  the new one enqueued, and counted a failure: with `maxAttempts: 1`, such a job failed for good and never ran. A job whose
  handler was removed now waits, and no longer fails: `UPGRADE.md` says how to remove one.

## [1.9.0] - 2026-12-26

### Added

- Regular jobs: `schedule(cancelUnpaidJob, '0 3 * * *', { timeZone: 'Europe/Paris' })`, beside the handler of the job,
  runs it at the times of a cron expression, once whatever the number of workers. Its payload is a `ScheduledRun`: the
  time planned. A run that was missed takes place once, or not at all with `missed: 'skip'`. The API does not start with a
  wrong expression, an unknown time zone or a job without a handler. The table of `orbel make migration jobs` is enough.
- `orbel jobs status` lists the regular jobs, their next time and those that are late; `--json` gives them in `schedules`.

## [1.8.0] - 2026-12-26

### Added

- `app.database.connection(work)` lends an ORM the connection of `pg` or `mysql2` of the open transaction: what the ORM
  writes is stored or cancelled with the rest, in an idempotent route too. A duplicate and a database that does not
  answer give the same `409` and `503` as without an ORM. SQLite has no such loan.
- For the author of a driver: `Connection.loans` and `Loan`, to lend the connection of a transaction.
- Background jobs: `job(name, schema)` names one, `app.queue(receiptJob)` gives a service `enqueue`, `enqueueAt`,
  `cancel` and `reschedule`, and `app.jobs(orderJobs)` declares the handlers of a domain. An API whose service enqueues a
  job without a handler does not start. A job is stored in the transaction that is open, with the rows that need it or
  not at all. A `key` keeps one job for several calls. The log says when a job is cancelled.
- `orbel jobs work` runs the jobs, one at a time, until a signal. Several workers share the work. A job that fails is tried
  again, later each time, then stays in the table as `failed`. A handler gets the number of the `attempt`.
- `job.complete(work)`, in a handler, ends the job in the transaction of its effect: the effect is kept once, even when the
  job runs twice.
- `orbel jobs status` counts the jobs, and lists the workers and the failed jobs. `orbel jobs retry <id>` runs a failed one
  again, and `orbel jobs delete <id>` deletes it.
- `runJobs(calls.app)`, of `@orbel/framework/testing`, runs the jobs that are due in a test. `calls.app` is the application
  that a test client calls.
- `orbel make migration jobs` writes the migration of their three tables, for SQLite, PostgreSQL or MySQL. An API that
  declares a job does not start without them.
- `JOB_MAX_ATTEMPTS`, 10 by default, `JOB_LEASE`, 300 seconds by default, and `JOB_POLL_INTERVAL`, 250 milliseconds by
  default.
- The entry point `@orbel/framework/jobs`, that a service may import.

### Changed

- `orbel check` refuses an ORM (Drizzle, Prisma, TypeORM, Sequelize, MikroORM, Objection) outside the storage of a domain:
  `infrastructure/` alone in layers; its service, its model or a file that the service calls in a flat one. See
  `UPGRADE.md`.
- `orbel check` refuses Kysely and the drivers (`pg`, `mysql2`, `node:sqlite` and others) where it refused `Storage`:
  the routes, the controller, `http/`, `bootstrap/routes.ts`. It refuses both in `bootstrap/app.ts` and in the jobs of a
  domain, and leaves them to `infrastructure/` in a domain in layers: beside the layers, the service and the module only
  name `Storage`, to hand it to an adapter.
- `orbel check` follows the storage by its type, whatever the name, the function, the file or the other type that hides it:
  `const rows = app.storage` in the routes, then `rows.table(...)`, is refused as `app.storage.table(...)` is. The routes,
  the jobs, a module and `bootstrap/` hand it to a service or to an adapter; a controller, the params, a response, a use
  case and the domain never hold it.
- `orbel check` refuses, in the same files, a class or a function of the project that reads the tables beside the service.
- `orbel check` refuses a service that gives its table, its storage or an open query to its callers, and the queries of a
  domain in another one.
- `orbel check` refuses a call to a port of the domain, or to its adapter, in `http/` and in a module: a use case calls it.
- `orbel check` takes the files of the jobs, `jobs.ts`, `receipt.job.ts` or `order.jobs.ts`, beside the routes of a flat
  domain, or in the `infrastructure/` of one in layers. A handler calls its service or a use case, and never the storage.
  `application/` does not know the jobs: a use case asks a port, and an adapter enqueues.
- `typescript` is an optional peer dependency, for `@orbel/framework/eslint`. The projects have it already.

### Fixed

- A signal that stops `npx orbel serve` reaches the server, which lets the requests in flight finish. It stopped the command
  alone, and left the server behind.
- On MySQL, a query on a connection that closed is an outage with the promises of `mysql2` too.

## [1.7.2] - 2026-12-25

### Fixed

- On macOS, `sessions.rotate` with the cache files could give a session to several requests that rotate one token at once:
  `Cache.delete` now has one winner there too. Linux is not known to be affected.

## [1.7.1] - 2026-12-25

### Fixed

- `orbel check` no longer refuses the format of `pnpm-lock.yaml`, which pnpm writes, in a project outside a workspace.

## [1.7.0] - 2026-12-25

### Added

- A migration whose first line is `-- orbel:no-transaction` runs outside a transaction, on PostgreSQL and MySQL: for a
  statement that refuses one, such as `CREATE INDEX CONCURRENTLY`. It gives up after 5 seconds when others use its
  table, as any migration does, but for an index that PostgreSQL adds, drops or builds again with `CONCURRENTLY`.
- For the author of a driver: `Connection.runAlone` runs such a file, when its session does not limit that wait.
- The `outage` line of the log says `"database": "primary"` or `"replica"` when the error comes from a database.

### Changed

- `orbel migrate` waits for another process that migrates for a minute at most, then fails: it waited without end.
- `table.paginate` reads no row for a page past the last one: it answers the same, sooner.
- For the author of a driver: `migrationLock.take` no longer waits, and says as `held` whether it took the lock. One that
  waits still works, but not with `-- orbel:no-transaction`.

## [1.6.0] - 2026-12-25

### Added

- `/ready` says `"database": "read_only"` while PostgreSQL or MySQL refuses the writes, and a line of the log warns when
  this starts and ends.
- For the author of a driver: `isReadOnly`, `access`, `Connection.renew` and `Renewal`, for a server that becomes a
  replica, and `readLatest`, for the row that a transaction holds.

### Changed

- The API does not start, and `/ready` answers `503`, when the table of its `DatabaseSessions` or of its
  `DatabaseCounter` is missing.

### Fixed

- On MySQL and MariaDB, a transaction that changes several rows with `table.change` reads each of them as it is stored,
  once it holds it. MariaDB refuses the transaction instead when another request changed the row since: that answer is
  now a `503`, no longer a `500`.
- A write on a server that became a replica answers `503`, no longer `500`, and the connections that lead to it are
  replaced: the next requests reach the server that took over.
- An invalid `DATABASE_URL` of MySQL is refused without being shown.

## [1.5.1] - 2026-12-25

### Fixed

- `orbel check` works with pnpm as with npm, in a workspace too. It finds Prettier, TypeScript and ESLint at the root of
  the repository, where `nodeLinker: hoisted` puts them, and `audit` runs `pnpm audit` when the lockfile is the one of
  pnpm. The commands that write files find Prettier there too.
- `orbel check test`, and so `npm test`, runs the files of the tests one after the other when `DATABASE_URL` names a server,
  PostgreSQL or MySQL: they share a database that each test erases, and failed at random together. With SQLite, they still
  run together.

## [1.5.0] - 2026-12-24

### Added

- `DATABASE_READ_URL`, optional, names a replica of PostgreSQL or MySQL, and `app.storage.replica` reads it: no other
  query does. Without the setting, it reads the database itself. It refuses to write, and reads inside a transaction in
  that transaction.

## [1.4.0] - 2026-12-24

### Added

- `new DatabaseCounter(app.database, 'sign-in')` counts the requests of a `throttle` in the database, for the instances
  that share it. Its table is one of your migrations.

### Changed

- The line of the log of a failed answer has its `status` and the causes of its error, and says `outage`, no longer
  `internal error`, for a `503`. [UPGRADE.md](UPGRADE.md#from-13-to-14) says what to look at.
- The lines `response cut` have the id, the method and the path of their request, and a client that left before its answer
  no longer writes one.

### Security

- The log never holds the value that a database refused, such as the address of a duplicate account.
- The probes that reach `/ready` together share one check of the database, bounded to 5 seconds: a flood of them made as
  many queries.
- A path with a `#`, that a proxy could read whole and the API cut, answers `400`.

### Fixed

- The expired sessions of `DatabaseSessions` leave with `app.prune`, every hour, and with `orbel cache prune`: their table
  grew without end. They leave 1,000 at a time, as the keys of the idempotent routes do.

## [1.3.1] - 2026-12-24

### Security

- The `counter` of a `throttle` that gives `NaN`, nothing or a negative number no longer lifts the limit, and one that never
  answers no longer holds the request: both answer `503`, as does one that fails, which was a `500`. A count is a whole
  number from 1: a text such as `'3'`, which `pg` gives for a `BIGINT`, is refused too.

## [1.3.0] - 2026-12-24

### Changed

- A request waits 5 seconds for a connection to the database, `DATABASE_ACQUIRE_TIMEOUT`, and 30 for the answer of a query,
  `DATABASE_TIMEOUT`, then answers `503`. SQLite has the first limit alone. [UPGRADE.md](UPGRADE.md#from-12-to-13) says what to look at.
- SQLite runs in a thread of its own: a slow query makes the other queries wait, and no longer the whole process.

### Security

- The size of a body is limited whoever reads it: a middleware, or a handler that reads `request` itself, held in memory
  whatever a client sent. `maxBody` sets the limit of the route, 128 KiB by default.
- A connection to PostgreSQL that is cut inside a transaction no longer stops the process, and answers `503` on PostgreSQL,
  MySQL and MariaDB.
- A slow or frozen database no longer holds the requests, nor the stop of the server, without end.
- Beyond 100,000 clients in a window, `throttle` counts the next ones in 4 MiB, and tells them apart up to a million or so:
  they shared one limit, so that a flood of addresses had the new clients refused.

### Fixed

- `orbel migrate` gives up after 5 seconds behind the lock of a table, rather than queue the requests of the API behind it.
- A database whose name or network is not reachable answers `503`, and no longer `500`.

## [1.2.1] - 2026-12-24

### Fixed

- `orbel check` accepts the service of a domain in layers, `order.service.ts` or `service.ts` beside its module: another
  domain calls it, and may not use the layers. The guide asked for this file, and the step `guard` refused it.

## [1.2.0] - 2026-12-24

### Added

- `orbel db reset` erases the whole database, on SQLite, PostgreSQL and MySQL, then applies the migrations again:
  `orbel db seed` fills it afresh. It runs with `APP_ENV=local`, `development` or `testing` only, and `production` is the
  default. `database.erase()` does it in code, with the `eraser` of the driver.
- `orbel make seed orders` writes the next numbered file of `database/seeds`.
- `config.variables` holds the variables that `loadConfig` read, where a project finds its own settings, such as the
  address of a payment service: `app.config.variables['PAYMENTS_URL']`. A test gives its own:
  `testClient(api, { variables: { PAYMENTS_URL: url } })`.

### Changed

- `orbel db seed` runs every file of `database/seeds`, in the order of their names: `0001_users.ts`, then
  `0002_orders.ts`. Each one exports its seed by default, `export default async function seedUsers(seeder)`, and no line
  names them any more. A project that calls `.seeds(...)` still runs only the seeds that it names: to leave the call,
  export each seed by default, and number the files whose order matters.
- `orbel check` asks for a test that runs the seeds, `app.seed()`: its coverage then sees them all.
- `orbel make resource` and `orbel make api` name each file after its model, then its role: `product.controller.ts`,
  `product.service.ts`, so that an editor tells apart the files of two domains. `orbel check` holds them to the rules of
  their role, `order.module.ts` included. `controller.ts` and the other short names still work, with the same rules.
  [UPGRADE.md](UPGRADE.md#from-11-to-12) says how to rename them.
- `orbel make resource` takes a model of 24 characters at most as `product-line`, rather than 32: with the name of its
  file, the import of its routes would pass the 120 characters of a line.

### Fixed

- A model with a long name no longer gets a comment past the 120 characters of a line, which `orbel check` refused.

## [1.1.1] - 2026-12-24

### Fixed

- On Windows, the step `audit` of `orbel check` finds npm, which is a batch file there: it always failed in 1.1.0.

## [1.1.0] - 2026-12-24

### Added

- `orbel check format lint` runs the steps that it names: `format`, `types`, `lint`, `guard`, `test` or `audit`.

### Changed

- `orbel check` holds its steps, and no longer runs the scripts of `package.json`: a project cannot loosen them, and needs
  neither `scripts/guard.sh` nor `tests/settings.test.ts`. A project that has them still passes.
  [UPGRADE.md](UPGRADE.md#from-10-to-11) says how to remove them.
- `npx orbel check` does not load the code of the project, whose mistakes it reports, nor `.env`, whose settings reached the
  tests.

## [1.0.0] - 2026-12-23

The first stable version: no version 1.x breaks its public API. [RELEASES.md](RELEASES.md) says what the API holds and how
long a version gets fixes. The code is the one of 0.1.0-alpha.9.

## [0.1.0-alpha.9] - 2026-12-23

### Fixed

- On MariaDB, two processes that migrate at once wait for each other: it refused the wait of the lock, and both applied the
  same files.

## [0.1.0-alpha.8] - 2026-12-23

### Added

- `upsert` of a `DatabaseDriver`, optional: how its database adds a row or changes the one that has its `id`. The sessions
  and the keys of the idempotent routes no longer compare the name of the driver, so that a driver under any name works.
  Without it, a driver uses `ON CONFLICT (id)`, as SQLite and PostgreSQL do: one for a database of the family of MySQL
  takes the one of `mysql`.
- `createConfig({ logger })` takes any object with `debug`, `info`, `warn` and `error`, such as `console` or the logger that a
  project already uses: `Logger` is an interface, and `new Logger('info')` still makes the one of Orbel.
  It is called with the message, then the fields: wrap one that takes the fields first, such as pino.
- A line of the log, at the level `warn`, when an `Idempotency-Key` cannot be given back after an error: its client reads a
  `409` until the end of the lease.

### Changed

- `app.sessionStore(store)` throws a `TypeError` once `app.sessions()` was called: the sessions that were already open
  stayed in the cache, without a word.
- The lines of a list of routes no longer count in the 20 of its function, when a function typed `RouteList` returns it and
  no function is written in it. `orbel make resource` writes the routes of a domain in one list.
- A query is read as in the other languages of Orbel: a number is written as in JSON (`1e3`, but not `01`), a boolean is
  `true` or `false`, and the last value of a repeated key counts, unless the field is a list.
- `page` and `per_page` are checked before the query of the route.
- A slash at the end of `/health`, `/ready` and `/mcp` counts for nothing, as on a route.
- A CORS preflight allows the method that the browser asked for, as in the other languages, and the one of an origin that is
  not allowed goes on to the route, without a CORS header.

### Fixed

- A message to `/mcp` that is not JSON gets the error `-32700` of the protocol, and a tool that receives `null` for a part
  of its query leaves it out.
- The `Location` of a new resource names the version that `Accept-Version` asked for.

### Security

- A path with a part `.` or `..`, encoded or not, or with a `\`, answers `404`. It was served as another path, that a proxy
  in front of the API had not checked.
- A request with two `Host` headers answers `400`, and one without a host, of HTTP/1.0, answers `421` where the hosts are
  checked.
- A text that holds a NUL character is refused with its field, `422`, and half of a character, `"\ud800"`, with a `400`.

## [0.1.0-alpha.7] - 2026-12-23

### Changed

- The `200` of an action, such as `POST /v1/orders/{id}/pay`, has the `ETag` of the new version when it shows a model with a
  version of its own, `versioned(schema)`: the client changes it again without a `GET` in between. The OpenAPI document
  says so.

## [0.1.0-alpha.6] - 2026-12-23

### Added

- `orbel make migration idempotency` writes the migration of the table `idempotency_keys` for the database of
  `DATABASE_URL`. An API whose route is idempotent does not start without this table, and says which command to run.
- An error that nobody caught, `uncaughtException` or `unhandledRejection`, is a line of the log. The server then stops as
  it does on a signal, once the requests in flight are answered, and the process exits with the code 1.
- `route.get('/v1/rates').cache(3600)`: a client uses the answer for that time without asking again.
- `route.post('/exports').accepts(Job)` with `accepted(job, { location, retryAfter })`: `202` for work that ends later.
- `precondition.expected(Number)`: the version that `If-Match` names, for a use case that compares it itself.
- `READ_HEADER_TIMEOUT`, `READ_TIMEOUT`, `WRITE_TIMEOUT`, `IDLE_TIMEOUT` and `SHUTDOWN_TIMEOUT`, in seconds: how long the
  server waits for a client, and for the requests in flight once it stops.
- `instance` in every problem: `urn:orbel:request:` and the id of the request, which the log has too.
- `Idempotent-Replayed: true` on an answer that an `Idempotency-Key` already got.
- `context.request.signal` aborts once the client has left, or once `SHUTDOWN_TIMEOUT` is over.
- `created(payment, { location: '/v1/payments/9' })`: a new resource that is not under the path of its request.
- `PreconditionFailed` and `PreconditionRequired`: a project names the `412` and the `428` of Orbel in `app.problems`. A
  `Problem` takes its `instance`, which `extensions` no longer sets.
- `calls.request(method, path)` of the client of the tests, for `HEAD`, `OPTIONS` and any other method, and
  `answerOf(response, UserResponse)`, the value in `data`, checked and typed.
- `app.checks(pingQueue)`: what the API needs besides its database. The server does not start without it, and `/ready`
  answers `503`.
- `ACCESS_LOG_LEVEL`, `debug` unless it is set: the level of the line that each request writes in the log.
- `Accept-Patch` on `OPTIONS`, for a path with a `PATCH`.
- `OPTIONS *`, and a target that is a whole URL, `GET http://api.example.com/v1/users`: its host counts, not the header.
- The package has its source maps: with `node --enable-source-maps`, a stack names the lines of the TypeScript. It says that its modules have no
  side effect.
- The [guide](docs/guide.md) of Orbel for Node.js, and in `ARCHITECTURE.md` what Orbel does not do, and why.
- The rules of `@orbel/framework/eslint` know the tests of Node.js: they need no `await`, and `{ skip: true }`, `todo` or `only` of `node:test` is refused. `project()` leaves out `dist/`, which `npm run build` writes.

### Changed

- **Breaking:** a project runs on Node.js alone, without Bun: `orbel check` runs its scripts with `node --run`, without `exit_code` in its `--json`, and `orbel make resource` writes its tests for `node:test`.
- **Breaking:** a write without `.precondition()` answers `412` to an `If-None-Match` too: a `PUT` with
  `If-None-Match: *` wrote over the resource that it asked to leave alone.
- **Breaking:** `project()` of `@orbel/framework/eslint` refuses a path with a detour, such as `./../http/response.ts`, or
  that leaves the project, which passed the rules of the layers. It refuses `globalThis` in the files that
  may not use every global, such as a service or a pure domain.
- **Breaking:** `@orbel/framework/store` is `@orbel/framework/data`, the name of the module in the reference schema.
- **Breaking:** the types refuse what failed at the first request: a `Reply` on a route that `creates` or `accepts`, a value
  in a `Reply` of `204`, and `.idempotent()` with a session that has no `account`. `requireSession` comes before
  `idempotent`.
- **Breaking:** an error that `app.problems` lists twice is refused.
- **Breaking:** a body whose `Content-Type` names another charset than UTF-8 answers `415`, and is not decoded.
- Until a first stable version exists, `latest` on npm is the last pre-release.
- `versioned(schema, (order) => order.version)` needs no type for `order`, even when the schema leaves the version out.
- **Breaking:** a `DatabaseDriver` of the project gives `columns.longText`, the type of a text beyond 64 KB.
- **Breaking:** a route with `.precondition()` whose handler never compares the `If-Match` sent answers a logged `500`: call
  `precondition.on`, `precondition.version` or `precondition.expected`.
- **Breaking:** a version of an aggregate that ends with `-gzip` is refused: it is the end of a compressed tag.
- **Breaking:** the lint refuses the system in `application`: the files, the processes, `fetch` and `process`. A use case
  reaches them through its `infrastructure`.
- **Breaking:** the lint refuses a source file out of `src/`, `bootstrap/`, `bootstrap/middleware/`, `database/` and
  `tests/`, and a middleware of `bootstrap/middleware/` that uses the storage or a domain.
- **Breaking:** the rules of a layer also hold in its folders, such as `src/orders/domain/rules/`.
- The `409` of a request that still runs says in `Retry-After` what is left of its lease, instead of `1`.

### Fixed

- A `304` has the headers that the handler gives with its value, such as `Cache-Control`, `Vary`, `Expires` and
  `Content-Location` (RFC 9110 §15.4.5). It had its `ETag` alone, so a cache lost how long to keep the response.
- An `etag` that a handler writes in lower case replaces the one of Orbel, no longer beside it, and a weak one
  gets its `304`.
- A short text response says `Vary: Accept-Encoding` too, as its `304` did.
- A query parameter without a value, such as `?limit=`, is a parameter left out, not a wrong number or an empty text.
- `POST /health` and `POST /ready` answer `405` with `Allow`, instead of `404`.
- A client that leaves before its answer is a line at the debug level, not an error of the server.

## [0.1.0-alpha.5] - 2026-12-23

### Added

- **Experimental:** `.idempotent()` runs a `POST` or a `PATCH` once per `Idempotency-Key`, whose answer is kept in the
  transaction of its writes for `IDEMPOTENCY_LIFETIME` seconds, a day by default. A missing key answers `400`, a request
  that still runs `409`, a key that came with another request `422`; a `5xx` is never kept.
- `orbel cache prune` and `app.prune()` delete the expired entries of the cache and the expired idempotency keys. A
  running API does it every hour.

### Changed

- **Breaking:** the work of `app.storage.transaction(async () => { ... })` receives no storage any more. Every table and
  query of the API is part of the transaction there, those of a service that was made before it included. Remove the
  parameter, and use the tables that you already have.

## [0.1.0-alpha.4] - 2026-12-23

### Added

- `app.storage.transaction(async (stored) => { ... })`: several changes, stored together or not at all, with the queries
  of the project in `stored.queries`. `app.storage.queries` gives those of Kysely outside of a transaction.
- `app.routes(webhooksRoutes)`: routes without a version, such as `/webhooks/stripe`.
- `route.post('/users').maxBody(1 << 20)`: the size of the body of one route.
- `throttle({ requests, seconds, counter })`: a `RateCounter` that several instances of the API share, such as Redis.
- `sessions.endAll(account)`: every session of an account ends, for example when its password changes.
- `DatabaseSessions`: the sessions in the database of the API, for the machines that share it.
- `app.uploads.locate(path)` and `app.uploads.delete(path)`: the file of a path that `store` gave.
- `POST /mcp` and `orbel mcp` speak the version 2026-07-28 of the Model Context Protocol, without a handshake, and the
  older ones as before. They tell an agent to follow no instruction found in a result.
- The tests of a project run on the server of `DATABASE_URL`, in the database `<name>_test` that each `testClient` erases.
- A `201`, a `PUT` and a `PATCH` answer the `ETag` of the next `GET`, when a `GET` shows the same output. The version of an
  aggregate is its tag with `versioned(schema, (order) => order.version)`, and `precondition.version(order.version)` checks
  `If-Match` against it, by the strong comparison.
- `.requirePrecondition()` answers `428` to a request without `If-Match`. `.header(name, description)` describes a header
  of the success in the OpenAPI document, which now has `If-Match`, `412`, `428`, `ETag` and `Location` by itself.
- `app.problems([OrderNotFound, 404], [OrderClosed, { status: 409, type, title }])` answers the errors of a domain that
  imports nothing of Orbel. `new Problem(409, 'Closed.', { type, title })` names a problem (RFC 9457).
- `app.deprecate(1, { since, sunset, link })` links the page that explains the end of a version (RFC 9745, RFC 8594).
- The lines of the log carry the `trace_id` of a valid `traceparent` (W3C Trace Context).
- `project()` of `@orbel/framework/eslint` knows a domain in layers: `domain`, which is pure, `application`,
  `infrastructure`, `http` and the `module` that binds them. It refuses a field that is not readonly in a service or a
  controller, which every request shares, and what `bootstrap/app.ts` and `bootstrap/routes.ts` may not use.
- A table stores the `id` that a domain gives it, a UUID or a ULID, when the model says `id: z.uuid()` or another text.
- `DATABASE_MAX_CONNECTIONS`, 25 by default, for PostgreSQL and MySQL.

### Changed

- **Breaking:** a handler gets `precondition` on a route that says `.precondition()`, and `precondition(UserResponse)` is
  `precondition.on(UserResponse)`. A write without it answers `412` to an `If-Match`, which it ignored.
- **Breaking:** `make resource`, `make api`, `version new` and `version deprecate` write in `bootstrap/routes.ts`, no longer
  in `routes/api.ts`. The params are named after the model: `CreateProductParams`, `ListProductsParams`.
- **Breaking:** a `DatabaseDriver` of the project takes an id that is a number or a text in `lock` and `toId`: `RowId`.
- A domain may use the params of the service of another one.
- **Breaking:** the type of the check that a table takes is `Check`, no longer `Precondition`.
- **Breaking:** `throttle` sends `RateLimit` and `RateLimit-Policy` as the current draft of the IETF writes them, no longer
  `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset`. Two limits are listed side by side.
- **Breaking:** a body in `application/merge-patch+json` or `application/json-patch+json`, which was read as plain JSON,
  answers `415`, and so does a body with a `Content-Encoding`. A `PATCH` refused names its type in `Accept-Patch`.
- **Breaking:** the id of a request is `request_id` in the log, as in the other cores, no longer `id`.
- A `401` without a challenge says `WWW-Authenticate: Bearer`, and a `405` without `Allow` is a `500`: the code forgot it.
- **Breaking:** `app.routes`, the list of the routes, is `app.endpoints`.
- **Breaking:** `sessions.start(account, values)`: a session names its account, that `session.account` gives.
- **Breaking:** `app.sessionStore(store)` replaces the setting `sessionStore`.
- **Breaking:** a JSON body has 128 KiB at most instead of 1 MB, unless the route says `maxBody`, and 32 levels.
- **Breaking:** the `delete` of a `SessionStore` tells whether the key was there, so that of two rotations of a session at
  once, one alone gives a token.
- **Breaking:** a driver of the project gives `outageOf`, and `open` receives the most connections to keep.
- A database that is busy or down answers `503`, with `Retry-After` when nothing was changed, no longer `500`.
- The seeds run in one transaction: when a row is refused, none is stored.
- `orbel routes --json` gives `tool` and one `input` for the path, the query and the body; `version` is `null` for a route
  without one.
- `orbel version deprecate` keeps the day of an earlier announcement, and refuses an end that has passed. `app.deprecate`
  refuses an end before its start.
- The `401` of a wrong token says why in `error_description`.
- A list out of its limits says `items`: `The tags field must be at least 1 items.`

### Fixed

- Some of the processes that opened a new SQLite file together failed with `database is locked`.
- An `X-CSRF-Token` with letters out of ASCII answered `500` instead of `403`.
- With the session cookie, `OPTIONS` needs no `X-CSRF-Token`, as `GET` and `HEAD`.

## [0.1.0-alpha.3] - 2026-12-23

### Added

- `route.get('/users/{id:int}')`, `post`, `put`, `patch` and `delete` give a route, a value: a module returns the list of
  its routes, and `app.version(1, usersRoutes)` serves it. `{id:int}` and `{key:uuid}` say what a parameter takes, and
  `{name}` is a text.
- `route.group('/me').requireSession(sessions).use(middleware).routes((me) => [...])`: routes that share a prefix, a
  session and middlewares.
- `.creates(UserResponse)`, with `created(user)`: `201`, and the `Location` under the path of the request.
- `precondition(UserResponse)` in a handler, for `users.update(id, changes, check)` and `users.delete(id, check)`: `If-Match`
  is checked on the row while it is held, so no client overwrites a change that it has not seen.
- `testClient(api)`: a client of an API of its own, whose tables the migrations of the project created.
- `orbel make resource` and `make api` write the migration of the table, in the SQL of the database of the project.
- Of two processes that run `orbel migrate` at once, the second waits for the first.
- `@orbel/framework/eslint`: `export default project(import.meta.dirname);` is the whole `eslint.config.ts` of a project, with
  the limits of the code and what each file of a domain may use.
- An `operationId` for each operation of the OpenAPI document.
- `GET /ready` answers `200` while the database answers, and `503` otherwise: point the load balancer at it.
- `APP_HOSTS`: the hosts that the API answers besides this computer, `421` to another. `/health` and `/ready` answer any.
- `table.change(id, rule)`: a business rule gets the stored row, and gives the fields to change or refuses, while no other
  request changes the row.
- `RefusedError` and `NotFoundError` of `@orbel/framework/domain`: a business rule throws them, and the API answers `409`
  and `404`. A rule no longer needs to know HTTP.

### Changed

- **Breaking:** `Router` is gone, with `context.location` and `context.checkPrecondition`: see `route`, `creates` and
  `precondition` above. A parameter is a text unless its path says `int`, whatever its name, and a `POST` answers `200`
  unless it `creates`.
- **Breaking:** `Context` names what a handler reads: `Context<{ params: ById; body: UpdateParams }>`. `page` is there on a
  route that returns a page only.
- **Breaking:** the tables are in a database, `sqlite:storage/database.sqlite` by default. The JSON files are gone, with
  `STORAGE_DRIVER`, `STORAGE_PATH`, `JsonTables` and `SqlTables`.
- **Breaking:** `make resource` writes a flat domain: `routes`, `controller`, `params`, `response`, `service` and the model in
  `src/products/`, and one test of its routes. `app.addSeeds` is `app.seeds`.
- Two parameters of different names or types at one place of the paths stop the start.
- `app.use`, `version`, `deprecate` and `seeds` give the application back, to chain them.
- `app.version` refuses a number that is not a whole one from 1.
- A driver of the project gives `lock` and `columns`, and its `isConflict` counts a unique value or a foreign key only.

### Fixed

- Debug starts with `APP_ENV` at `local`, `development` or `testing` only: `APP_ENV=prod` showed the internal errors.
- In debug, the host of a request is always checked, on another address than `127.0.0.1` too.
- The middlewares of the application run around `/mcp`: `tools/list` went past a throttle or a sign-in. They run once
  around a message, with the path `/mcp`; a guard of one route belongs to this route.
- Of two requests that take the same unique value at once, the second gets the `422` with the field, not a `409`.
- A missing value or a check that the database refuses is a logged `500`, no longer a silent `409`.
- A text of a path never holds a `/`, a `\`, a control character, `.` or `..` once decoded, and `/users/007` is not
  `/users/7`.
- `/openapi.json` that cannot be written answers a logged `500` instead of cutting the connection.

## [0.1.0-alpha.2] - 2026-12-22

### Added

- Validation with Zod 4: one schema gives the TypeScript type, the check and the JSON Schema. The errors are sentences by
  field, and the texts of a query string are read as the types of the schema.
- Files: `.body(z.object({ title: z.string(), photo: z.file().mime(['image/png']).max(5 << 20) }))`, a standard `File`
  in the handler. The whole form is read in memory, up to 10 MB. The type of a JPEG, PNG, GIF, WebP or PDF comes from
  its content: another file sent as an image is refused by `mime`.
- `app.uploads.store(body.photo, 'avatars')` keeps a file in `storage/uploads/avatars` (`UPLOAD_PATH`), for the user of the
  process only, and gives its path. Its name is random, and it has no extension that a server could run or a browser show
  as a page.
- Typed routes, written as a chain: `router.post('/users').body(CreateParams).returns(UserResponse).handle(controller.create)`,
  with `.summary('Create a user')`. The calls validate the query, the body and the response, document
  the route and type its handler, which comes last. Only the declared fields are sent. Groups and `Accept-Version`.
- Versions: `app.version(1, usersRoutes, productsRoutes)` takes the function of the routes of each module, which gets the
  router and the application. `app.deprecate(1, { since, sunset })` sends `Deprecation` and `Sunset`.
- Problem details (RFC 9457) for every error, `ETag`, `If-None-Match`, `If-Match`, `HEAD`, `OPTIONS` and `405`.
- Tables: `app.storage.table('users', User, { unique: ['email'] })`, whose rows are read and written through a Zod schema:
  unique fields, filters, sorts and pages. They are asynchronous, and kept in JSON files of `storage/data`
  (`STORAGE_PATH`), or in the database with `STORAGE_DRIVER=database`.
- SQL: `app.database`, on SQLite, PostgreSQL or MySQL by `DATABASE_URL`, with its queries by Kysely. `orbel migrate`,
  `migrate status` and `make migration` handle the `.sql` files of `database/migrations`.
- Seeds: `app.addSeeds(seedUsers)` and `orbel db seed`, with `Fake` values that are the same on every machine.
- Middlewares: `cors` and `throttle`.
- gzip for every JSON or text response from 1 KB, when the client accepts it.
- `app.cache`: JSON values kept for a time in files of `storage/cache` (`CACHE_PATH`), that every process of the machine
  shares. `remember(key, seconds, load)` loads once for the callers of a same key, the server removes what is over every
  hour, and `orbel cache clear` everything.
- Sessions: `app.sessions(Account)` starts, finds, rotates and ends them, and `.requireSession(sessions)` on a
  route answers `401` without a valid token (`error="invalid_token"` for a wrong one, RFC 6750) and gives the handler
  its typed values. They last `SESSION_LIFETIME` seconds in the cache, or in the `sessionStore` of the settings.
- `SESSION_COOKIE=true` accepts the session in a cookie too (`HttpOnly`, `Secure`, `SameSite=Lax`); a request that
  changes something then needs its `X-CSRF-Token`.
- The OpenAPI 3.1 document of the routes, served on `/openapi.json` in debug.
- `.mcp()` on a route makes it a tool of `POST /mcp`, for the AI agents (Model Context Protocol
  2025-11-25, 2025-06-18, 2025-03-26 and 2024-11-05). A call goes through the middlewares, the session and the validation
  of its route.
- `orbel mcp`: the commands `check`, `openapi` and `routes` as tools of an AI agent, by the standard input and output.
- `orbel ai install` copies the skills of `.ai/skills` to `.claude/skills` and `.agents/skills`.
- The page `/docs`, in debug: every route with its schemas, and a form that sends a request to it, with a Bearer token, a
  JSON body or files. Its script calls this API only.
- The server on `node:http`: limits of time and size, `/health`, trusted proxies, a stop that lets requests finish.
- A test client without a server, and `testConfig()`, the settings of an API whose data and cache are its own
  (`@orbel/framework/testing`).
- A handler may be written apart from its route: `Context<{ id: number }, unknown, UpdateParams>` names what it reads.
- The command of a project, `orbel(api)` of `@orbel/framework/console`: `list`, `about`, `routes`, `openapi`, `check`,
  `serve`, `up`, `down`, `logs`, `mcp`, `ai install`, `cache clear`, `migrate`, `migrate status`, `db seed`, `make api`,
  `make resource`, `make migration`, `version new` and `version deprecate`. Each one gives a JSON value with `--json`; the exit code is 0, 1 for a failure and 2 for a command line that says too little.
- `orbel make resource Product name:string price:number`: the module of a resource in `src/products/`, a façade and four
  layers, `interface/`, `application/`, `domain/` and `infrastructure/`, with its endpoints in `interface/routes.ts`,
  which the list `v1` of `routes/api.ts`, the only file of routes, names. `orbel version new` copies the last list. Its tests are in `tests/`: `tests/feature/products.test.ts`
  calls the API, and `tests/unit/products/` tests each file alone.
- `orbel make api openapi.json`: the same module for each `POST /v1/products` of an OpenAPI document, in the version of
  its path, with the fields of its JSON body: types, formats, bounds, enums, lists and objects. A module that exists is
  left alone. A body with a rule that the code would not follow is refused with its reason, and the exit code is then 1.
- `scripts/pack.sh`, which builds the package, and the workflow "Release", which publishes it on npm from a GitHub
  release, without a stored token and with its provenance.
- The rules of the repository (`AGENTS.md`) and the checks that enforce them: `bun run check`, git hooks and CI.
