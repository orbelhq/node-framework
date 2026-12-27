# Architecture

## Start

`bootstrap/app.ts` of a project exports `api(config)`, which builds the `App` with what the project adds: its middlewares
(`use`), its open versions (`versions`), its routes without a version (`routes`) and its deprecated versions
(`deprecate`). `run`, `orbel` and `testClient` then serve the domains of a folder, that nothing lists:

1. `http/domains.ts` reads each folder of `src/`, in the order of their names, by `import()` (`http/files.ts`). It keeps the
   functions that `module`, `routes` and `jobs` export (`http/entries.ts`), and refuses a domain that would answer nobody.
2. `http/opened.ts` calls each entry once. In each open version, a domain answers with its last entry until this version;
   the entry of a version that is not open goes to `app.pending`.
3. `App` adds the routes after those of `bootstrap/app.ts`, then the jobs.

Each route is checked and compiled when it is added: its path into the tree, its middlewares into one handler, its schemas into
the reader of its input. A wrong declaration throws at once, so that it stops the start and never answers a request.

A route is a value that a chain builds: `route.get('/users/{id:int}').returns(User).handle(users.show)`. The path, the
query, the body and the session give its handler their types.

## Request flow

```text
node:http → createListener (foundation/listener.ts, foundation/request.ts): a Request, the hosts of APP_HOSTS (421)
  → App.fetch (http/app.ts), Gate (http/gate.ts): the route, for the log and the most bytes of the body, X-Request-Id, one
                             line of log at the debug level, gzip (http/compress.ts), default headers
                             (http/headers.ts): Cache-Control, nosniff, CSP, Referrer-Policy, Vary
  1. GET /health, GET /ready        → 200, or 503 while the database does not answer, in one check that the probes share
                                      (http/probes.ts)
     GET /openapi.json, GET /docs   → the document and its page, in debug only (routing/openapi.ts, docs/); the entry points are one
                                      table by path (http/entry.ts), and another method gets a 405 at step 4, unless a
                                      route of the project takes it
  2. middlewares of app.use         → the first one outermost: cors(...), throttle(...) (cors/, throttle/)
     POST /mcp                      → the routes marked .mcp() as tools (http/mcp.ts, mcp/): no foreign Origin (403), the
                                      version of the protocol in the headers and in the body, one answer for each message;
                                      a call goes to its route with the credentials of the message
  3. Accept-Version: 1              → /users is /v1/users (http/version.ts)
  4. find the path (routing/tree.ts)→ 404, 405 with Allow, OPTIONS 204, HEAD runs GET; a tree walked in O(segments):
                                      fixed text, then {id:int}, then {key:uuid}, then a text
  5. the middlewares of the route   → Deprecation and Sunset of its version, those of its groups, then its own
  6. requireSession                 → 401 without a valid token, 403 for the cookie without X-CSRF-Token (session/)
  7. If-Match, If-None-Match        → of a write: 412 when the route does not check them, 428 when it requires If-Match
                                      (http/precondition.ts)
     Idempotency-Key of .idempotent()→ 400 without one; a key that got its answer gives it after 8 (idempotency/)
  8. read the input (http/input.ts) → the path, the query and the body by their Zod schemas: 400, 413, 415, 422
  9. call the handler               → what it returns, or a Reply, or a refusal that it throws; one that never compared the
                                      If-Match sent is a logged 500
 10. write the reply (http/reply.ts)→ the output by its schema, in {"data": ...}; 201 with Location for created, 202 for
                                      accepted, 204 for none; the ETag of a GET, of a change, and of an
                                      action (POST) that shows a model with a version; 304 for If-None-Match
                                      (http/etag.ts), with the headers of the 200 that a cache keeps
Any error (http/failure.ts)         → application/problem+json: a Problem as it says, an error of app.problems
                                      (http/problems.ts), a refusal of domain by its kind (409,
                                      404, 422), a database that is busy or down 503, any other one a logged 500; the log
                                      never holds the text of an error (log/failure.ts), and says where to
                                      look first (log/origin.ts). Its
                                      instance is the id of the request; once the client left, a failure is a line of debug
```

`run` (`foundation/run.ts`) opens the application first: the database answers, and the tables of the idempotent routes and of
the jobs exist. A SIGINT, a SIGTERM or an error that nobody caught (`foundation/stop.ts`) then ends it: no new connection, up to
`SHUTDOWN_TIMEOUT` seconds for the requests in flight, 2 for the connections of the database, and the code 1 after an error,
whose line is in the log.

SQLite answers in a thread (`database/sqlite-thread.ts`), as `node:sqlite` stops the one that calls it: a slow query holds
the queries behind it, and never `/health` nor a route without a database.

## A request sent twice

A route with `.idempotent()` keeps its answers in the table `idempotency_keys` (`idempotency/keys.ts`), that
`orbel make migration idempotency` creates (`idempotency/table.ts`), inside its middlewares and its session: a client is
signed in before it gets an answer kept for it. The row is named by a hash of the account of the session (or else of
`Authorization`), the method, the path and the key.

1. The claim stores the row, committed at once, for a lease of 60 seconds: the same request answers `409`, with what is left
   of the lease in `Retry-After`, then the answer that was kept, with `Idempotent-Replayed: true`.
2. The handler runs in a transaction that holds the row. The answer is written there, beside what the handler writes: a
   crash leaves both or none.
3. An error or a `5xx` rolls all of it back and gives the key up. After a crash, the end of the lease does.

`Database.transaction` keeps its connection in an `AsyncLocalStorage`: a service that was made when the application
started writes in the transaction of the request that uses it. A handler that outlasts its lease still holds its row: another
request waits for it on the lock, then reads its answer. SQLite has one connection, so a transaction makes the other queries
of the process wait: it must not wait for one of them itself, such as a load that another request started with
`cache.remember`.

`Database.connection` lends an ORM the connection of that transaction (`database/loan.ts`): the pool of the driver tells
the loan which one it gave. The work gets a guard in front of it, which refuses a call once the work or the transaction is
over, as the pool may have given the connection to another request. A `begin` of the ORM would store the writes too early:
it becomes a savepoint (`database/savepoints.ts`). SQLite, whose connection lives in its thread, has none to lend.

## A background job

A job is a name and a schema (`jobs/job.ts`), apart from its handler, as the service that enqueues it is also the one that its
handler calls. `app.queue` gives a service a `Jobs`, whose types are those of the names and of the schemas (`jobs/jobs.ts`), and
`app.jobs` takes the handlers (`jobs/registry.ts`). A job that is enqueued and has no handler stops the start. The queue is
the table `orbel_jobs`, that `orbel make migration jobs` creates (`jobs/table.ts`) with `orbel_job_workers`, the signs of life
of the workers, and `orbel_job_schedules`, the next time of each regular job.

1. The name, the payload and the options are checked before any write. The payload is checked as JSON gives it back, since
   that is what the job will read (`jobs/payload.ts`). An error names fields, and never a value.
2. The row goes in with all its values, those by default too, in the transaction of `Database.transaction` if one is open
   (`jobs/queue.ts`). A key that is taken updates its row to the same key: the row is held, and read in the same transaction.
3. `cancel` and `reschedule` change a job that is `queued`. PostgreSQL and MySQL hold the row with `SELECT ... FOR UPDATE`
   before the write; SQLite, which has no such lock, writes first and reads after. The answer is the state that decided.

`orbel jobs work` (`foundation/work.ts`) runs them, in a process of its own (`jobs/worker.ts`):

1. It reads the jobs that are due among those that have a handler in its code, the `high` ones first: the others are left to
   the workers of another release. It takes one of them with an `UPDATE` that names the attempt it read: of two workers, one
   changes the row. The more a worker loses, the more jobs it chooses among (`jobs/choice.ts`). A transaction that a
   deadlock undid runs again (`jobs/runs.ts`).
2. The row holds a `lease_id` and the end of the lease. The handler runs outside any transaction.
3. The end deletes the row, and a failure writes the time of the next attempt (`jobs/failure.ts`), both only for that
   `lease_id`: a worker whose lease is over changes nothing. An outage has the end written again, never the work done again,
   until the lease ends.
4. A lease that ended makes the job due again. After its last attempt, or once it expired, the job is `failed`.

A handler may end its job itself with `job.complete` (`jobs/completion.ts`): one transaction deletes the row, for that
`lease_id` only, then runs the work. After a connection that was lost in its commit, the worker writes the failure: it finds
no row when the commit was kept.

`schedule` gives a job the times of a cron expression (`jobs/schedule.ts`, `jobs/cron.ts`). The worker compares them with the
clock that it reads at each turn, and asks the table nothing more until a time comes or 10 seconds have passed
(`jobs/schedules.ts`):

1. An `UPDATE` that names the time it read moves the row to the next time, and the job is stored in the same transaction: of
   several workers, one records the run.
2. A worker that starts gives the rows its expressions. While two releases run, those of the last worker started that lives
   (`jobs/signs.ts`) are kept: a worker reads the rows, then the workers, and writes its values again when it is that one.

`orbel jobs status`, `retry` and `delete` (`jobs/board.ts`) read and change the tables, without the handlers.

`jobs/dialect.ts` holds what each database writes its own way: its clock, which is the only one that counts, its types, its
answer to a key that is taken and its codes for a deadlock.

## Modules

The table of AGENTS.md lists the folders of `src/` and what each one holds. A folder is a module: the others import its
`index.ts` alone, which ESLint checks, and `tests/` has the same folders.

| What differs from the other cores | Why                                                                                                                                                                 |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kysely`, `zod`                   | Peer dependencies: SQL and validation are theirs, and the project shares their only copy                                                                            |
| `problem/`, `headers/`            | Parts of `Http` in the schema. `session`, `idempotency`, `mcp` and `throttle` use one or both, and `http` uses most of these: inside `http` they would make a cycle |
| `App` in `http/`                  | `foundation` holds what needs the server of `node:http`: the client of the tests calls the `App` without it                                                         |
| `docs/`                           | The page of the routes, with the only script that a browser runs. `http` serves it and `foundation` uses `http`: inside `foundation` it would make a cycle          |
| `postgres/`, `mysql/`             | A driver is a value that the project gives to its `App`: no project installs the packages of a database that it does not use                                        |
| `src/eslint/`                     | The limits of the code, that the project imports in its `eslint.config.ts`                                                                                          |
| `servers/`                        | What runs on Node.js: the server, and the databases on a real PostgreSQL and MySQL. `bun test` runs the rest                                                        |

## Extension points

- **A database**: a `DatabaseDriver` of `database/driver.ts`, given to the `App`.
- **A store of sessions**: a `SessionStore`, given to `app.sessionStore`; `DatabaseSessions` is one.
- **A destination of the log**: `writeLog` in the settings, that receives each line, whole. Its form is the one of the log
  format that every Orbel version shares, and no project changes it.
- **A counter of requests**: a `RateCounter`, given to `throttle`, that several machines share; `DatabaseCounter` is one.
- **A middleware**: `(exchange, next) => Response`, given to `app.use`, to a group or to a route. To refuse a request, throw
  a `Problem`.
- **A command**: a line of a list of `console/`, with its tests. Its run returns a value and a text, and never prints.

## What Orbel does not do, and why

Each line is a choice, the same in every language when it is about HTTP
([the common table](https://github.com/orbelhq/.github/blob/main/docs/architecture/REFERENCE-SCHEMA.md)). A proposal that
adds one of them starts by showing what changed in its reason.

| Left out                                           | Why                                                                                                                                                                                |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `406 Not Acceptable`, XML                          | There is one representation, JSON. RFC 9110 §12.4.1 lets a server send it whatever `Accept` says                                                                                   |
| `Last-Modified`, `If-Modified-Since`               | An `ETag` says more: a date is precise to the second, and two changes in one second would look the same                                                                            |
| `Accept-Language`                                  | The messages are in English. A client shows its own text, from the `type` of a problem and the names of the wrong fields                                                           |
| JSON Patch (RFC 6902), JSON Merge Patch (RFC 7396) | The fields of the first are not those of the resource, and a `null` of the second removes one: neither goes through the schema of the body. A `PATCH` sends the fields that change |
| Decorators, `reflect-metadata`                     | Node.js does not run a decorator, and the types that it would read are gone once it runs. A route is a value, which the compiler checks                                            |
| A container that builds the objects                | `user.routes.ts` of a flat domain, or `order.module.ts`, calls the constructors: the compiler says what is missing, and a reader sees what depends on what                         |
| Relations between models, lazy loading             | A read that hides queries is slow without a sign of it. A join is written with Kysely, in the `user.service.ts` or the `infrastructure/` of its domain                             |
| A bus of events                                    | A use case calls another one. Work that must survive a crash is a background job, stored in the transaction of the row that needs it                                               |
| Plugins                                            | A middleware, a driver, a store and a counter are functions and objects that the project gives (see Extension points)                                                              |
| Another validator beside Zod                       | One schema gives the check, the type and the OpenAPI document: two libraries would give two truths                                                                                 |
