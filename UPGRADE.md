# Upgrade guide

The versions `0.x` may break: each release says here what a project changes. `CHANGELOG.md` lists everything else.

## From 0.1.0-alpha.3 to the next release

| Before                                     | After                                                                                                 |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `app.routes`, the list of the routes       | `app.endpoints`                                                                                       |
| `sessions.start(values)`                   | `sessions.start(account, values)`, where `account` names the user for ever, such as `String(user.id)` |
| `createConfig({ sessionStore: store })`    | `app.sessionStore(store)`, before the versions                                                        |
| `SessionStore.delete` returns nothing      | It tells whether the key was there                                                                    |
| A JSON body of 1 MB at most                | 128 KiB, or `.maxBody(1 << 20)` on the route that needs more                                          |
| A driver of the project without `outageOf` | `outageOf(error)`: `'busy'`, `'lost'` or `undefined`; `open(url, maxConnections)`                     |
| `database.queries.withTables<Tables>()`    | `database.queries.$extendTables<Tables>()`, the name that Kysely keeps                                |

The sessions that are open end with the upgrade: a session now keeps its account, and an older one has none.
