# Orbel for Node.js — core

The Orbel framework core for Node.js and TypeScript: an API-first micro framework to prototype and design APIs fast,
without a runtime dependency.

This is an alpha: its API may still change, and it is not on npm yet. Applications start from the skeleton
[orbelhq/node](https://github.com/orbelhq/node).

## A quick example

```ts
import { App, created, loadConfig, pageOf, run } from '@orbel/framework';
import { type Infer, integer, object, string } from '@orbel/framework/schema';

const CreateParams = object({ email: string().email(), name: string().max(80) });
const UserResponse = object({ id: integer(), email: string(), name: string() });

const app = new App(loadConfig());
const users = app.database.table<Infer<typeof CreateParams>>('users', { unique: ['email'] });

app.version(1, (router) => {
  router.get('/users', { returns: pageOf(UserResponse) }, ({ page }) => users.list(page));
  router.get('/users/{id}', { returns: UserResponse }, ({ params }) => users.find(params.id));
  router.post('/users', { body: CreateParams, returns: UserResponse }, ({ body, location }) => {
    const user = users.create(body);

    return created(location(user.id), user);
  });
});

await run(app);
```

The contract of a route is written once: it validates the input, types the handler (`params.id` is a number, `body` a
`{ email, name }`), limits the response to the declared fields and documents the route.

## What you get

| Topic       | Behaviour                                                                                                            |
| ----------- | -------------------------------------------------------------------------------------------------------------------- |
| Responses   | `{"data": ...}`, with `meta` for a page; `201` with `Location`; `204`                                                |
| Errors      | Problem details (RFC 9457): `422` with every wrong field, `404`, `405`, `409`, `412`, `413`, `415`                   |
| Caching     | An `ETag` on each `GET`, `304`, and `If-Match` against lost updates                                                  |
| Versions    | `/v1`, or `Accept-Version: 1`; `Deprecation` and `Sunset`                                                            |
| Database    | SQLite, included in Node.js: tables without a migration while you design                                             |
| Compression | gzip for a JSON or text response from 1 KB, when the client accepts it                                               |
| Middlewares | `cors({ origins })`, `throttle({ requests, seconds })`, and your own functions                                       |
| Files       | `body: form({ photo: file().types('image/png').max(5 << 20) })`, a standard `File` in the handler                    |
| Sessions    | Bearer tokens stored as hashes: `session: sessions` protects a route and types `session.values`                      |
| Cache       | `new Cache({ seconds: 60 }).remember(key, load)`, in memory: one load per key at a time                              |
| OpenAPI     | The 3.1 document, on `/openapi.json`, and a page to read it on `/docs`, with `APP_DEBUG=true`                        |
| AI agents   | `mcp: true` makes a route a tool of `POST /mcp` (MCP), with its session and its validation                           |
| Commands    | `bunx orbel list`: `make resource`, `routes`, `openapi`, `check`, `serve`, `up`, `version new`, and `--json` for all |
| Tests       | `client(app).get('/v1/users')`, without a server                                                                     |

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
