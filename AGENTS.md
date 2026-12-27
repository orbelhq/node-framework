# AGENTS.md — Orbel Node.js core

The single source of rules for every agent and every human. `CLAUDE.md`, `.github/copilot-instructions.md` and
`.cursor/rules/project.mdc` only point here.

This is the core of the Orbel framework for Node.js, written in TypeScript (package `@orbel/framework` on
npm). Application code never lives here: it lives in a project started from the skeleton `orbelhq/node`.

## Verify

| Task                                     | Command                                                     |
| ---------------------------------------- | ----------------------------------------------------------- |
| Everything, before declaring a task done | `bun run check`                                             |
| One step                                 | `bun run format`, `types`, `lint`, `guard`, `test`, `audit` |
| Format                                   | `bunx prettier --write .`                                   |
| Build the package into a folder          | `sh scripts/pack.sh <folder>`                               |
| The tests of `tests/http` on Node.js     | `bun run node`                                              |
| The package in a new project             | `bun run consumer`                                          |
| The code on Node.js and a real database  | `DATABASE_URL=postgres://... bun run servers`               |

`bun run check` runs, in order: Prettier, `tsc --noEmit`, ESLint, `scripts/guard.sh`, `bun test` with coverage and
`bun audit`. CI runs the same command. `bun install` installs the git hooks: the fast checks before each commit,
`bun run check` before each push. Bun is the toolchain (pinned in `packageManager`); the code runs on Node.js
(`engines`). A task is finished only when `bun run check` passes; a step you could not run is reported as not run,
with its cause, never as passed. A change of `foundation`, `session`, `idempotency`, `jobs`, `data`, `database`, `postgres` or `mysql` also runs
`bun run servers` on both servers, as the CI job `Database servers` does; that job also runs `bun run node` and `bun run consumer`. The CI job `Duplication` refuses duplicated code
in `src/`.

## Limits (blocking)

| Rule                                                                                                     | Limit     | Checked by                                     |
| -------------------------------------------------------------------------------------------------------- | --------- | ---------------------------------------------- |
| Cyclomatic complexity of a function                                                                      | 5         | ESLint `complexity`                            |
| Statements in a function                                                                                 | 12        | ESLint `max-statements`                        |
| Lines of a function                                                                                      | 20        | ESLint `orbel/max-lines-per-function`          |
| Nesting of blocks (`if`, loops, `switch`, `try`) in a function                                           | 2         | ESLint `max-depth`                             |
| Nesting with a function literal in a function (a closure counts as a block)                              | 2         | ESLint `no-restricted-syntax`                  |
| Vague names: `data`, `item(s)`, `temp`, `tmp`, `helper(s)`, `manager(s)`, `util(s)`, `foo`, `bar`, `baz` | 0         | ESLint `no-restricted-syntax`, guard for files |
| An import past a façade, or a dynamic `import()`                                                         | 0         | ESLint                                         |
| Parameters of a function or a constructor                                                                | 3         | ESLint `@typescript-eslint/max-params`         |
| Lines of a file / characters of a line                                                                   | 300 / 120 | ESLint `max-lines`, `max-len`, Prettier        |
| Covered lines and functions of every file a test loads                                                   | 100%      | `bun test` (`bunfig.toml`)                     |

- The limits hold for tests too. An `else if` continues its `if` and does not nest. A test file is flat: a
  `describe` around a `test` nests a function literal for nothing, so name the cases instead.
- A list of routes declares and decides nothing: when a function typed `RouteList` returns one, `return [...]`, the lines
  of the list do not count, unless a function is written in it. Never split a list to fit.
- A vague word counts as a whole name or a word of one, wherever the name is declared: `userData`, `$data`,
  `RAW_DATA`, `#helper`, `progressBar`; not `database` nor `TEMPLATE`. Object keys and type members are not
  checked: they spell the wire contract (`data`, `meta`). `src/data/` has the name of the module in the reference schema. Destructure under a name of role: `const { data: user }`.
- One exception, decided by the maintainer: `src/http/files.ts` may call `import()`, since the domains and the seeds of a
  project are the files of its folders. `eslint.config.ts` holds it, a test pins it, and no other file gets one.
- The tests at the root of `tests/` lint every other TypeScript file with the same rules, keep every rule of the presets
  an error, pin the limits above and the settings of `tsconfig.json`, `bunfig.toml`, `.prettierrc.json` and
  `package.json`, and show each limit refusing code. Loosening one fails `bun test`.

## Never (blocking: `bun run check`)

- A directive that quiets a check: `eslint-disable`, `/* eslint */`, `oxlint-disable`, `biome-ignore`,
  `prettier-ignore`, `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`, a coverage ignore. ESLint ignores inline
  configuration (`noInlineConfig`) and `scripts/guard.sh` refuses the comment. No justification makes one acceptable.
- A rule turned off or down to a warning, an override for some files (but for the exception above), an ignored file, a second configuration or
  an ignore file of a tool, a raised limit, a lower coverage, a changed script of `package.json`.
- A test left out: `only`, `skip`, `todo`, `if`, `failing` and their forms, `xit`, `xtest`, `xdescribe`.
- The `Bun` global or a `bun` import outside `bun:test`: the code runs on Node.js.
- A test out of `tests/`, or a source file without its test in `tests/`, at the same path, importing it
  (`src/routing/tree.ts` → `tests/routing/tree.test.ts`): coverage only sees the files a test loads. The façade of a
  module that no project imports has none.
- A list of debt or of exceptions: the code starts within the limits and stays there.

## Never (review)

These cannot be checked by a tool; the reviewer refuses the pull request.

- Change `scripts/guard.sh`, `tests/`, `.githooks/`, `.github/` or a setting of a tool without a reason the pull
  request states: CI runs the copy of the pull request, so these files are only as safe as their review.
- Claim a file, symbol, API, CVE, metric or command you did not observe in the repository or a real tool output.
- Weaken, delete or mock away a test so that it passes, or remove a security or quality requirement to simplify.
- Write code whose only purpose is to quiet a check: fix the cause.
- Keep dead code, an unreachable branch, an unused export or commented-out code.
- Add a speculative abstraction, a factory, an empty layer, an interface with one implementation, or a feature that
  the task did not ask for.
- Reach Bun or a module by a road ESLint cannot see (`createRequire`, `globalThis['Bun']`), or nest blocks in code
  that runs at the top level of a module.

## Parity

The cores of all languages share one design: the same responsibilities, modules and boundaries, the same names for
the same concepts, the same behaviour, a public API in the same spirit. [The table of the cores](https://github.com/orbelhq/.github/blob/main/parity/cores.md)
says where each one keeps each concept.

- A version differs only where an idiom, the official tools or the style guide of its language require it; the table
  names that reason (`idiom:`). Any other difference is a drift to fix (`gap:`), never a choice.
- A new module, or a new role for one, enters the table first. Blocking, in CI (`Parity`): a file that no concept
  holds, or a file of the table that is missing. In review: behaviour, names and public API, which no tool compares.
- Share the concept, write native TypeScript: never translate the code of another core.

## Architecture

- Each folder of `src/` is a module; its `index.ts` is its façade. Another module imports only that façade
  (`../http/index.ts`, or `./http/index.ts` from the root of `src/`), never a file behind it, and nothing climbs two
  folders: ESLint refuses it. Modules are flat; a dependency between two modules goes one way only (review).
- Each module depends only on the ones above it, `domain`, `problem`, `headers` and `filesystem` on none, `log` on
  `problem` alone:

  | Module              | Holds                                                                                          |
  | ------------------- | ---------------------------------------------------------------------------------------------- |
  | `domain`            | The refusals of a business rule, that name no status                                           |
  | `problem`           | The errors that a client may read (RFC 9457), and the wait that ends in one                    |
  | `headers`           | The headers set on a response, the tags of its encodings                                       |
  | `log`               | The lines of the log, in JSON, their levels, and where an error comes from                     |
  | `filesystem`        | The files that only the user of the process reads, written whole, and those that clients send  |
  | `cache`             | The results of slow work, in files that the processes of a machine share                       |
  | `validation`        | What Zod does not say: the sentences of the errors, the JSON Schema of a route, typed texts    |
  | `config`            | The settings of the environment, the trusted proxies                                           |
  | `database`          | The SQL database: its queries (Kysely), its migrations, SQLite, and what a driver gives        |
  | `postgres`, `mysql` | The drivers of these databases, that a project gives to its `App`                              |
  | `data`              | What a service needs beside Kysely, seeds and uploads                                          |
  | `routing`           | The routes and their groups, their typed context, their tree, and their OpenAPI 3.1 document   |
  | `cors`              | What a browser may ask from another site                                                       |
  | `throttle`          | The limit of requests of a client                                                              |
  | `session`           | The sessions, by Bearer token or by cookie, kept in the cache, the database or another store   |
  | `idempotency`       | The answers of the requests with an `Idempotency-Key`, kept in the transaction of their writes |
  | `jobs`              | The background jobs: declaration, table, written in the transaction that asks, and worker      |
  | `mcp`               | The Model Context Protocol, and the routes as tools for AI agents                              |
  | `docs`              | The page that shows the routes to a developer, and sends requests to them                      |
  | `http`              | `App`: a `Request` goes in, a `Response` comes out; input, `ETag`, gzip, errors and versions   |
  | `foundation`        | The application behind `node:http`, or its worker, until a signal or an error stops it         |
  | `testing`           | A client without a server, and the settings of an API under test                               |
  | `eslint`            | The limits of the code, for this repository and for the projects, and the roles of a domain    |
  | `console`           | The command `orbel` of a project: it describes, checks, serves and writes the API              |

- Projects import `@orbel/framework`, `/data`, `/database`, `/postgres`, `/mysql`, `/jobs`, `/testing`, `/eslint` and
  `/console` (`exports` of `package.json`). `src/index.ts`, and the `exports.ts` of `database`, `jobs` and `eslint`, say
  what a project gets of modules whose façade serves the others too: a name there is a promise until the next major
  version. The package holds JavaScript, as Node.js does not strip the types of a dependency.
- `src/docs/client.js` is the only JavaScript of `src`, as a browser runs it unchanged. It has the same checks as the
  rest: TypeScript reads its JSDoc types.
- No global mutable state: everything hangs off the application object. `testing` alone keeps one, the last API that a
  test opened, to give its connections back.
- Node.js built-ins first (`node:` imports); a runtime dependency needs a reason that the pull request states.
- The schemas are those of Zod, a peer dependency: the project and the core share one copy. Never wrap or hide them.
  So is Kysely, for SQL: a value goes through its parameters, never in the text of a query. `pg` and `mysql2` are optional
  peers: only a project that uses their database installs them.
- What reads or writes a table is asynchronous, and runs unchanged on SQLite, PostgreSQL and MySQL.
- Export only what a project uses. An exported name cannot change in a minor release; a breaking change goes to
  `main`.

## Code

- TypeScript idioms first: `tsconfig.json` is strict (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`,
  `erasableSyntaxOnly`, `verbatimModuleSyntax`), ESLint runs `typescript-eslint` `strictTypeChecked` and
  `stylisticTypeChecked`. No `any`, no non-null assertion, no enum, no parameter property: Node.js runs the code by
  stripping its types.
- Imports are static, at the top of the file; relative imports name the file with its extension (`./tree.ts`).
- Split a function by what it decides (a table, a predicate, a step with a name), never into one-call wrappers.
- Names say the role: `pending`, `sessionToken`, `routesByShape`, never a vague word.
- Comments: a TSDoc comment on every exported name, in one or two sentences that say what the code cannot. No
  comment that repeats the code.
- Critical paths (routing, parsing, binding, middleware, serialization) keep the best complexity: no allocation per
  request that a precomputation removes, no quadratic loop. State the complexity in the TSDoc when it matters.
- Security by default: limits on every size read from a client, no client value in a path, a query or a header
  without validation, errors that reach the client are problem details (RFC 9457) and never leak internals.
- Behaviour tests cover every line and function. A system failure is reached through what the code already takes
  (a socket, an `AbortSignal`, a folder that is a file), never through a hook added for tests.

## Contract

- The wire contract is shared by every core and owned by none: statuses, headers (`X-CSRF-Token` for the session
  token), the problem+json and `{data, meta}` shapes and the security defaults follow the RFCs.
- The code is native TypeScript: the style of the API, the spelling of names, validation, error handling. The reference of a
  behaviour is the standard, never another core.
- Code, comments and messages in English. Commits follow Conventional Commits; a pull request holds exactly one
  commit (the `Single commit` check). Work goes to `1.x`, the default branch.

## Before you hand back

1. Reread your diff: over-engineering, dead code, useless comments, vague names.
2. Check the parity: a change of a module, a concept or a behaviour matches the other cores and their table, or a
   named idiom explains the difference.
3. Run `bun run check` and read its whole output.
4. Fix each failure at its cause, without disabling a rule or changing a test to pass.
5. Report facts: what you verified, what failed, and what you could not run, with the reason.
