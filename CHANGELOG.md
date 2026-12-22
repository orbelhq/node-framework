# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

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
