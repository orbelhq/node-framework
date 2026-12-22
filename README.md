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

> **Warning:** Version 0.x is an alpha: its API may still change. It is not ready for production.

## Getting Started

You need Node.js 26 or later, and [Bun](https://bun.sh) 1.5 to install and test the project:

```bash
git clone https://github.com/orbelhq/node my-api
cd my-api
bun install
cp .env.example .env
bun run dev
```

Your API answers on http://localhost:8000.

## A Quick Example

```ts
import { App, created, loadConfig, pageOf, run } from '@orbel/framework';
import { z } from 'zod';

const User = z.object({ id: z.int(), email: z.string(), name: z.string(), created_at: z.iso.datetime() });
const UserResponse = User.omit({ created_at: true });
const CreateParams = z.object({ email: z.email(), name: z.string().min(1).max(80) });

const app = new App(loadConfig());
const users = app.storage.table('users', User, { unique: ['email'] });

app.version(1, (router) => {
  router
    .get('/users')
    .returns(pageOf(UserResponse))
    .handle(({ page }) => users.paginate(page));
  router
    .get('/users/{id}')
    .returns(UserResponse)
    .handle(({ params }) => users.find(params.id));
  router
    .post('/users')
    .body(CreateParams)
    .returns(UserResponse)
    .handle(async ({ body, location }) => {
      const user = await users.create({ ...body, created_at: new Date().toISOString() });

      return created(location(user.id), user);
    });
});

await run(app);
```

What a route reads and answers is written once: it validates the input, types the handler (`params.id` is a number, `body` a
`{ email, name }`), limits the response to the declared fields and documents the route.

## Features

| Feature     | What you get                                                                                                        |
| ----------- | ------------------------------------------------------------------------------------------------------------------- |
| Responses   | `{"data": ...}`, with `meta` for a page; `201` with `Location`; `204`                                               |
| Errors      | Problem details (RFC 9457): `422` with every wrong field, `404`, `405`, `409`, `412`, `413`, `415`                  |
| Caching     | An `ETag` on each `GET`, `304`, and `If-Match` against lost updates                                                 |
| Versions    | `/v1`, or `Accept-Version: 1`; `Deprecation` and `Sunset`                                                           |
| Storage     | `app.storage.table('users', User)`: JSON files while you design, then a database, with the same code                |
| Database    | SQLite, PostgreSQL or MySQL by `DATABASE_URL`, `.sql` migrations, and `app.database.queries`, a Kysely              |
| Compression | gzip for a JSON or text response from 1 KB, when the client accepts it                                              |
| Middlewares | `cors({ origins })`, `throttle({ requests, seconds })`, and your own functions                                      |
| Files       | `.body(z.object({ photo: z.file().mime(['image/png']) }))`, kept by `app.uploads.store(photo, 'avatars')`           |
| Sessions    | `app.sessions(Account)`: Bearer tokens stored as hashes, or a cookie with a CSRF token for a browser; typed values  |
| Cache       | `app.cache.remember('rates', 60, fetchRates)`, in files of `storage/cache` that every process of the machine shares |
| OpenAPI     | The 3.1 document, on `/openapi.json`, and a page to try the routes on `/docs`, with `APP_DEBUG=true`                |
| AI agents   | `.mcp()` makes a route a tool of `POST /mcp` (MCP), with its session and its validation                             |
| Commands    | `bunx orbel list`: `make resource`, `make api`, `routes`, `openapi`, `check`, `migrate`, and `--json` for all       |
| Tests       | `client(app).get('/v1/users')`, without a server                                                                    |

Every change is listed in [CHANGELOG.md](CHANGELOG.md).

## Documentation

The guide on [orbelhq.com](https://orbelhq.com) covers PHP and Go today; the one for Node.js is not written yet. Until
then:

- the [README of the skeleton](https://github.com/orbelhq/node#readme) shows how to add a resource, use a database and run
  the API in a container;
- its [skills](https://github.com/orbelhq/node/tree/0.x/.ai/skills) explain each task, step by step, for you and your
  coding agent.

## Requirements

Node.js 26 or later.

## Versions and Support

Orbel follows [Semantic Versioning](https://semver.org); before 1.0, a minor version may break the API. The default
branch is `0.x`. How a version is released is in [RELEASES.md](RELEASES.md).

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
