# Orbel for Node.js — core

The Orbel framework core for Node.js and TypeScript: an API-first micro framework to prototype and design APIs fast,
with [Zod](https://zod.dev) for the validation and [Kysely](https://kysely.dev) for SQL.

This is an alpha: its API may still change, and it is not on npm yet. Applications start from the skeleton
[orbelhq/node](https://github.com/orbelhq/node).

## A quick example

```ts
import { App, created, loadConfig, pageOf, run } from '@orbel/framework';
import { z } from 'zod';

const User = z.object({ id: z.int(), email: z.string(), name: z.string(), created_at: z.iso.datetime() });
const UserResponse = User.omit({ created_at: true });
const CreateParams = z.object({ email: z.email(), name: z.string().min(1).max(80) });

const app = new App(loadConfig());
const users = app.storage.table('users', User, { unique: ['email'] });

app.version(1, (router) => {
  router.get('/users', { returns: pageOf(UserResponse) }, ({ page }) => users.paginate(page));
  router.get('/users/{id}', { returns: UserResponse }, ({ params }) => users.find(params.id));
  router.post('/users', { body: CreateParams, returns: UserResponse }, async ({ body, location }) => {
    const user = await users.create({ ...body, created_at: new Date().toISOString() });

    return created(location(user.id), user);
  });
});

await run(app);
```

The contract of a route is written once: it validates the input, types the handler (`params.id` is a number, `body` a
`{ email, name }`), limits the response to the declared fields and documents the route.

## What you get

| Topic       | Behaviour                                                                                                           |
| ----------- | ------------------------------------------------------------------------------------------------------------------- |
| Responses   | `{"data": ...}`, with `meta` for a page; `201` with `Location`; `204`                                               |
| Errors      | Problem details (RFC 9457): `422` with every wrong field, `404`, `405`, `409`, `412`, `413`, `415`                  |
| Caching     | An `ETag` on each `GET`, `304`, and `If-Match` against lost updates                                                 |
| Versions    | `/v1`, or `Accept-Version: 1`; `Deprecation` and `Sunset`                                                           |
| Storage     | `app.storage.table('users', User)`: JSON files while you design, then a database, with the same code                |
| Database    | SQLite, PostgreSQL or MySQL by `DATABASE_URL`, `.sql` migrations, and `app.database.queries`, a Kysely              |
| Compression | gzip for a JSON or text response from 1 KB, when the client accepts it                                              |
| Middlewares | `cors({ origins })`, `throttle({ requests, seconds })`, and your own functions                                      |
| Files       | `body: z.object({ photo: z.file().mime(['image/png']).max(5 << 20) })`, a standard `File` in the handler            |
| Sessions    | `app.sessions(Account)`: Bearer tokens stored as hashes, or a cookie with a CSRF token for a browser; typed values  |
| Cache       | `app.cache.remember('rates', 60, fetchRates)`, in files of `storage/cache` that every process of the machine shares |
| OpenAPI     | The 3.1 document, on `/openapi.json`, and a page to read it on `/docs`, with `APP_DEBUG=true`                       |
| AI agents   | `mcp: true` makes a route a tool of `POST /mcp` (MCP), with its session and its validation                          |
| Commands    | `bunx orbel list`: `make resource`, `routes`, `openapi`, `check`, `serve`, `up`, `migrate`, and `--json` for all    |
| Tests       | `client(app).get('/v1/users')`, without a server                                                                    |

## From JSON files to a database

The tables start as one JSON file each, in `storage/data`: a new field needs no migration. One process at a time writes
them. For more, set `STORAGE_DRIVER=database` and a `DATABASE_URL`, then run `bunx orbel migrate`: the code stays.

| `DATABASE_URL`                       | Needs                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| `sqlite:storage/database.sqlite`     | Nothing: Node.js includes SQLite                                                |
| `postgres://user:password@host/shop` | `bun add pg`, and `new App(config, [postgres])`, of `@orbel/framework/postgres` |
| `mysql://user:password@host/shop`    | `bun add mysql2`, and `new App(config, [mysql])`, of `@orbel/framework/mysql`   |

A MySQL server without TLS, such as one on your computer, also needs `?allowPublicKeyRetrieval=true` at the end of its
address: without it, the driver refuses to send a password that the network could read. A query that a table does not
have is written with Kysely: `app.database.queries.selectFrom('users')`.

`app.addSeeds(seedUsers)` gives `bunx orbel db seed` the rows to start with, from fake values that are the same on every
machine:

```ts
async function seedUsers(seeder: Seeder): Promise<void> {
  const users = new UsersService(seeder.storage);

  await seeder.add('users', 20, (fake, n) =>
    users.create({ email: `user${String(n)}@example.com`, name: fake.name() }),
  );
}
```

## Requirements

Node.js 26 or later.

## Contribute

Read [AGENTS.md](AGENTS.md), the single source of rules for humans and coding agents. Then:

```sh
bun install     # also installs the git hooks
bun run check   # what CI runs
```

## License

[MIT](LICENSE)
