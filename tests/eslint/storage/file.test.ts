import { expect, test } from 'bun:test';

import { linesOf } from '../typed.ts';
import { routes } from '../users.ts';

const refused = {
  'a direct use': routes("app.database.queries.selectFrom('users'); // refused"),
  'another name': routes(
    "const rows = app.database;\nconst list = rows.queries.selectFrom('users').list; // refused\nvoid list;",
  ),
  'a name of a name': routes('const a = app;\nconst { database: b } = a;\nconst c = b;\nvoid c.queries; // refused'),
  'the database': routes('const db = app.database;\nvoid db.queries; // refused'),
  'a replica': routes("const late = app.database.replica;\nlate.queries.selectFrom('users'); // refused"),
  'a key in brackets': routes("app['database']['queries'].selectFrom('users'); // refused"),
  'a key that varies': routes("for (const key of ['queries'] as const) {\nvoid app.database[key]; // refused\n}"),
  'a name taken out': routes('const { queries } = app.database; // refused\nvoid queries;'),
  'a method taken out': routes('const { page: open } = app.database; // refused\nvoid open;'),
  'a method taken out in depth': routes('const { database: { page } } = app; // refused\nvoid page;'),
  'a name given later': routes("let open;\nopen = app.database;\nopen.queries.selectFrom('users'); // refused"),
  'a method assigned': routes('let page;\n({ page } = app.database); // refused\nvoid page;'),
  'a list': routes("const all = [app.database];\nall.map((one) => one.queries.selectFrom('users')); // refused"),
  'a map': routes("const all = new Map([['a', app.database]]);\nvoid all.get('a')?.queries; // refused"),
  'an object': routes('const all = { a: app.database };\nvoid all.a.queries; // refused'),
  'a copy of the application': routes('const all = { ...app };\nvoid all.database.queries; // refused'),
  'a choice': routes('void (app.database ?? app.database.replica).queries; // refused'),
  'a function of the file': routes(
    'void rowsOf(app);',
    'function rowsOf({ database }: App): unknown {\nreturn database.queries; // refused\n}',
  ),
  'a function that gives it': routes(
    'void given(app).queries; // refused',
    'const given = (app: App) => app.database;',
  ),
  'a parameter with a default': routes('((from = app.database) => from.queries)(); // refused'),
  'the type of a field': routes('void app;', "export const all = (from: App['database']) => from.queries; // refused"),
  'a type parameter': routes(
    'void read(app.database);',
    "function read<S extends App['database']>(from: S): unknown {\nreturn from.queries; // refused\n}",
  ),
  'a type of the file': routes(
    'const open: Opener = app.database; // refused\nvoid open;',
    'interface Opener { readonly queries: unknown }',
  ),
  'an argument with a type of the file': routes(
    'read(app.database); // refused',
    'interface Opener { readonly queries: unknown }\nconst read = (from: Opener) => from.queries;',
  ),
  'a field with a type of the file': routes(
    'const database = app.database;\nread({ database }); // refused\nread({ database: app.database }); // refused',
    `interface Opener { readonly database: { readonly queries: unknown } }
const read = (from: Opener) => from.database.queries;`,
  ),
  'an argument of any type': routes(
    'read(app.database); // refused',
    'const read = <T>(from: T) => (from as { queries: unknown }).queries;',
  ),
  'an object of any type': routes(
    'read({ a: app.database }); // refused',
    'const read = <T>(from: T) => (from as { a: { queries: unknown } }).a.queries;',
  ),
  'an assertion': routes('void (app.database as { queries: unknown }).queries; // refused'),
  'an assertion in two steps': routes('void (app.database as unknown as { queries: unknown }).queries; // refused'),
  'an answer with a type of the file': routes(
    'void app;',
    'export const give = (app: App): { queries: unknown } => app.database; // refused',
  ),
  'the application under another type': routes(
    'const open: Opener = app; // refused\nvoid open;',
    'interface Opener { readonly database: { readonly queries: unknown } }',
  ),
  'the application of any type': routes('const all: unknown = app; // refused\nvoid all;'),
  'an object under another type': routes(
    'const all = { a: app.database };\nread(all); // refused',
    'const read = (from: { a: { queries: unknown } }) => from.a.queries;',
  ),
  'a list under another type': routes(
    'const all = [app.database];\nread(all); // refused',
    'const read = (from: { queries: unknown }[]) => from[0]?.queries;',
  ),
  'a function under another type': routes(
    'void given(app);\nconst give: Give = given; // refused\nvoid give;',
    'type Give = (app: App) => { queries: unknown };\nconst given = (app: App) => app.database;',
  ),
  'a class of the file': routes(
    'void new Kept(app.database).kept.queries; // refused',
    "class Kept {\nreadonly kept: App['database'];\nconstructor(from: App['database']) { this.kept = from; }\n}",
  ),
  'the open transaction': routes('void app.database.transaction(() => Promise.resolve()); // refused'),
};

const accepted = {
  'handing over': routes(`const { database } = app;
  const late = database.replica;
  void [new UserService(app.database), new UserService(database), new UserService(late), database];`),
  'handing over in a function': routes(
    'void build(app.database);',
    "const build = (from: App['database']): UserService => new UserService(from);",
  ),
  'the sessions of the framework': routes(
    'void new DatabaseSessions(app.database);',
    "import { DatabaseSessions } from '@orbel/framework';",
  ),
  'the application, given on': routes(
    'void [build(app), build2({ app })];',
    `const build = ({ database }: App): UserService => new UserService(database);
const build2 = (from: { app: App }): UserService => build(from.app);`,
  ),
  'a query of another thing': routes(
    'const page = { table: () => 1, queries: [] };\nvoid [page.table(), page.queries];',
  ),
};

const cases = { ...refused, ...accepted };
const lines = await linesOf(cases);

test.each(Object.keys(cases))('in one file, %s', (name) => {
  expect(lines.refused[name]).toEqual(lines.marked[name]);
});
