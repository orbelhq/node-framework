# Architecture

## Start

`bootstrap/routes.ts` of a project exports `api(config)`, which builds the `App`: its middlewares (`use`), its versions
(`version`), its routes without a version (`routes`), its seeds (`seeds`) and its deprecated versions (`deprecate`). Each
route is checked and compiled when it is added: its path into the tree, its middlewares into one handler, its schemas into
the reader of its input. A wrong declaration throws at once, so that it stops the start and never answers a request.

A route is a value that a chain builds: `route.get('/users/{id:int}').returns(User).handle(users.show)`. The path, the
query, the body and the session give its handler their types.

## Request flow

```text
node:http → createListener (server/listener.ts, server/request.ts): a Request, the hosts of APP_HOSTS (421)
  → App.fetch (http/app.ts): X-Request-Id, one line of log at the debug level, gzip (http/compress.ts), default headers
                             (http/headers.ts): Cache-Control, nosniff, CSP, Referrer-Policy, Vary
  1. GET /health, GET /ready        → 200, or 503 while the database does not answer (http/probes.ts)
     GET /openapi.json, GET /docs   → the document and its page, in debug only (openapi/, docs/)
  2. middlewares of app.use         → the first one outermost: CORS, throttle (middleware/)
     POST /mcp                      → the routes marked .mcp() as tools (http/mcp.ts, mcp/): no foreign Origin (403), the
                                      version of the protocol in the headers and in the body, one answer for each message;
                                      a call goes to its route with the credentials of the message
  3. Accept-Version: 1              → /users is /v1/users (http/version.ts)
  4. find the path (routing/tree.ts)→ 404, 405 with Allow, OPTIONS 204, HEAD runs GET; a tree walked in O(segments):
                                      fixed text, then {id:int}, then {key:uuid}, then a text
  5. the middlewares of the route   → Deprecation and Sunset of its version, those of its groups, then its own
  6. requireSession                 → 401 without a valid token, 403 for the cookie without X-CSRF-Token (sessions/)
  7. If-Match of a write             → 412 when the route does not check it, 428 when it requires it (http/precondition.ts)
  8. read the input (http/input.ts) → the path, the query and the body by their Zod schemas: 400, 413, 415, 422
  9. call the handler               → what it returns, or a Reply, or a refusal that it throws
 10. write the reply (http/reply.ts)→ the output by its schema, in {"data": ...}; 201 with Location for created, 204 for
                                      none; the ETag of a GET and of a change, 304 for If-None-Match (http/etag.ts)
Any error (http/failure.ts)         → application/problem+json: a Problem as it says, an error of app.problems
                                      (http/problems.ts), a refusal of domain by its kind (409,
                                      404, 422), a database that is busy or down 503, any other one a logged 500
```

## Modules

The table of AGENTS.md lists the folders of `src/` and what each one holds. A folder is a module: the others import its
`index.ts` alone, which ESLint checks, and `tests/` has the same folders.

| What differs from the other cores | Why                                                                                                                          |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `kysely`, `zod`                   | Peer dependencies: SQL and validation are theirs, and the project shares their only copy                                     |
| `postgres/`, `mysql/`             | A driver is a value that the project gives to its `App`: no project installs the packages of a database that it does not use |
| `src/eslint/`                     | The limits of the code, that the project imports in its `eslint.config.ts`                                                   |
| `servers/`                        | What runs on Node.js: the server, and the databases on a real PostgreSQL and MySQL. `bun test` runs the rest                 |

## Extension points

- **A database**: a `DatabaseDriver` of `database/driver.ts`, given to the `App`.
- **A store of sessions**: a `SessionStore`, given to `app.sessionStore`; `DatabaseSessions` is one.
- **A counter of requests**: a `RateCounter`, given to `throttle`, that several machines share.
- **A middleware**: `(exchange, next) => Response`, given to `app.use`, to a group or to a route. To refuse a request, throw
  a `Problem`.
- **A command**: a line of a list of `console/`, with its tests. Its run returns a value and a text, and never prints.
