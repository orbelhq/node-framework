<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/art/orbel-logotype-reverse.svg">
    <img src=".github/art/orbel-logotype.svg" alt="Orbel" width="260">
  </picture>
</p>

<p align="center"><strong>Production APIs, domain by domain.</strong></p>

<p align="center">
  <a href="https://github.com/orbelhq/node-framework/actions/workflows/ci.yml"><img src="https://github.com/orbelhq/node-framework/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://www.npmjs.com/package/@orbel/framework"><img src="https://img.shields.io/npm/v/@orbel/framework" alt="Latest version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License"></a>
</p>

## About Orbel

> **Note:** This repository holds the core of Orbel for Node.js and TypeScript. To build an API, start from the skeleton,
> [orbelhq/node](https://github.com/orbelhq/node).

Orbel is an open source framework for JSON APIs, organised by business domain. You write one line per endpoint and a
typed controller; Orbel validates the input, shapes the response, formats every error and documents the route. It
follows the same design in PHP, Go, Node.js and Rust, and keeps the idioms of each language.

The validation is [Zod](https://zod.dev) and the SQL is [Kysely](https://kysely.dev).

## Getting Started

You need Node.js 26 or later, and nothing else:

```bash
git clone https://github.com/orbelhq/node my-api
cd my-api
npm install
cp .env.example .env
npm run dev
```

Your API answers on http://localhost:8000.

## A Quick Example

```ts
import { App, created, loadConfig, pageOf, route, run } from '@orbel/framework';
import { z } from 'zod';

const User = z.object({ id: z.int(), email: z.string(), name: z.string(), created_at: z.iso.datetime() });
const UserResponse = User.omit({ created_at: true });
const CreateUserParams = z.object({ email: z.email(), name: z.string().min(1).max(80) });

const app = new App(loadConfig());
const users = app.storage.table('users', User, { unique: ['email'] });

app.version(1, () => [
  route
    .get('/users')
    .returns(pageOf(UserResponse))
    .handle(({ page }) => users.paginate(page)),
  route
    .get('/users/{id:int}')
    .returns(UserResponse)
    .handle(({ params }) => users.find(params.id)),
  route
    .post('/users')
    .body(CreateUserParams)
    .creates(UserResponse)
    .handle(async ({ body }) => created(await users.create({ ...body, created_at: new Date().toISOString() }))),
]);

await run(app);
```

The table `users` comes from a migration, `database/migrations/0001_create_users.sql`, that `npx orbel migrate` applies.

What a route reads and answers is written once: it validates the input, types the handler (`params.id` is a number, `body` a
`{ email, name }`), limits the response to the declared fields and documents the route.

## Features

| Feature     | What you get                                                                                                                                                                                          |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Responses   | `{"data": ...}`, with `meta` for a page; `201` with `Location`; `202` for work that goes on; `204`                                                                                                    |
| Errors      | Problem details (RFC 9457): `422` with every wrong field, `404`, `405`, `409`, `412`, `413`, `415`, `428`, and the `instance` that the log has too; `app.problems` for the errors of a pure domain    |
| Caching     | An `ETag` on each `GET` and change, and on an action that shows a versioned model, `304`, and `If-Match` against lost updates: `.precondition()`; `.cache(3600)` for a client that need not ask again |
| Versions    | `/v1`, or `Accept-Version: 1`; `Deprecation`, `Sunset` and a `Link`                                                                                                                                   |
| Routes      | `route.get('/users/{id:int}')`, with types in the path; `route.group('/me').requireSession(sessions)`                                                                                                 |
| Storage     | `app.storage.table('users', User)`: pages, filters, unique fields, rules that hold their row, transactions                                                                                            |
| Database    | SQLite in a file without any setup, PostgreSQL or MySQL by `DATABASE_URL`, `.sql` migrations, and Kysely                                                                                              |
| Compression | gzip for a JSON or text response from 1 KB, when the client accepts it                                                                                                                                |
| Middlewares | `cors({ origins })`, `throttle({ requests, seconds })`, and your own functions                                                                                                                        |
| Files       | `.body(z.object({ photo: z.file().mime(['image/png']) }))`, kept by `app.uploads`: `store`, `locate`, `delete`                                                                                        |
| Sessions    | `app.sessions(Account)`: Bearer tokens stored as hashes, or a cookie with a CSRF token for a browser; typed values                                                                                    |
| Sent twice  | `.idempotent()`, experimental: one write per `Idempotency-Key`, whose answer is kept in the same transaction; its table by `orbel make migration idempotency`                                         |
| Jobs        | `app.queue(receiptJob)` for the service, `app.jobs(orderJobs)` for what does it: work stored in the transaction of the row that needs it, that `orbel jobs work` runs and tries again                 |
| Cache       | `app.cache.remember('rates', 60, fetchRates)`, in files of `storage/cache` that every process of the machine shares                                                                                   |
| OpenAPI     | The 3.1 document, on `/openapi.json`, and a page to try the routes on `/docs`, with `APP_DEBUG=true`                                                                                                  |
| AI agents   | `.mcp()` makes a route a tool of `POST /mcp` (MCP), with its session and its validation                                                                                                               |
| Probes      | `/health` and `/ready`, with what the project adds: `app.checks(pingQueue)`; `ACCESS_LOG_LEVEL` for the line of each request                                                                          |
| Commands    | `npx orbel list`: `make resource`, `make api`, `routes`, `openapi`, `check`, `migrate`, and `--json` for all                                                                                          |
| Tests       | `(await testClient(api)).get('/v1/users')`, without a server, on a database of its own                                                                                                                |

`orbel check` holds each file of a project to its role: a flat domain, `routes`, `controller`, `params`, `response`,
`service` and its model, or one in layers, `domain`, `application`, `infrastructure`, `interfaces`, its `module` and,
when another domain calls it, its `service`.

Every change is listed in [CHANGELOG.md](CHANGELOG.md).

## Documentation

- The [guide](docs/guide.md) goes from an empty project to a server: TypeScript, the two forms of a domain, the database,
  concurrent writes, sessions and tests;
- [ARCHITECTURE.md](ARCHITECTURE.md) says how a request goes through the core, and what Orbel does not do, and why;
- the [README of the skeleton](https://github.com/orbelhq/node#readme) shows how to add a resource, use a database and run
  the API in a container;
- its [skills](https://github.com/orbelhq/node/tree/1.x/.ai/skills) explain each task, step by step, for you and your
  coding agent.

## Requirements

Node.js 26 or later.

## Versions and Support

Orbel follows [Semantic Versioning](https://semver.org): no version 1.x breaks the API of an earlier one. The default
branch `1.x` holds the current version and `main` the next major one. The support policy is in
[RELEASES.md](RELEASES.md), and the upgrade notes are in [UPGRADE.md](UPGRADE.md).

## Contributing

Thank you for considering contributing to Orbel! The [contribution guide](CONTRIBUTING.md) explains how to set up the
project from your fork and send a change, and [AGENTS.md](AGENTS.md) shows where each feature lives.

Questions, bugs and ideas go to the [issues of php-framework](https://github.com/orbelhq/php-framework/issues),
whatever the language.

## Code of Conduct

To keep the Orbel community welcoming to all, please read and respect the
[Code of Conduct](https://github.com/orbelhq/.github/blob/main/CODE_OF_CONDUCT.md).

## Security Vulnerabilities

Please do not open a public issue for a security problem: follow the
[security policy](SECURITY.md).

## License

Orbel is open source software licensed under the [MIT license](LICENSE).
