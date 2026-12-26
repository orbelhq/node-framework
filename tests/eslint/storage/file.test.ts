import { expect, test } from 'bun:test';

import { linesOf } from '../typed.ts';
import { routes } from '../users.ts';

const refused = {
  'a direct use': routes("app.storage.table('users', User); // refused"),
  'another name': routes(
    "const rows = app.storage;\nconst list = rows.table('users', User).list; // refused\nvoid list;",
  ),
  'a name of a name': routes('const a = app;\nconst { storage: b } = a;\nconst c = b;\nvoid c.queries; // refused'),
  'the database': routes('const db = app.database;\nvoid db.queries; // refused'),
  'a replica': routes("const late = app.storage.replica;\nlate.table('users', User); // refused"),
  'a key in brackets': routes("app['storage']['table']('users', User); // refused"),
  'a key that varies': routes("for (const key of ['table'] as const) {\nvoid app.storage[key]; // refused\n}"),
  'a name taken out': routes('const { queries } = app.storage; // refused\nvoid queries;'),
  'a method taken out': routes('const { table: open } = app.storage; // refused\nvoid open;'),
  'a method taken out in depth': routes('const { storage: { table } } = app; // refused\nvoid table;'),
  'a name given later': routes("let open;\nopen = app.storage;\nopen.table('users', User); // refused"),
  'a method assigned': routes('let table;\n({ table } = app.storage); // refused\nvoid table;'),
  'a list': routes("const all = [app.storage];\nall.map((one) => one.table('users', User)); // refused"),
  'a map': routes("const all = new Map([['a', app.storage]]);\nvoid all.get('a')?.queries; // refused"),
  'an object': routes('const all = { a: app.storage };\nvoid all.a.queries; // refused'),
  'a copy of the application': routes('const all = { ...app };\nvoid all.storage.queries; // refused'),
  'a choice': routes('void (app.storage ?? app.database).queries; // refused'),
  'a function of the file': routes(
    'void rowsOf(app);',
    'function rowsOf({ storage }: App): unknown {\nreturn storage.queries; // refused\n}',
  ),
  'a function that gives it': routes('void given(app).queries; // refused', 'const given = (app: App) => app.storage;'),
  'a parameter with a default': routes('((from = app.storage) => from.queries)(); // refused'),
  'the type of a field': routes('void app;', "export const all = (from: App['storage']) => from.queries; // refused"),
  'a type parameter': routes(
    'void read(app.storage);',
    "function read<S extends App['storage']>(from: S): unknown {\nreturn from.queries; // refused\n}",
  ),
  'a type of the file': routes(
    'const open: Opener = app.storage; // refused\nvoid open;',
    'interface Opener { readonly queries: unknown }',
  ),
  'an argument with a type of the file': routes(
    'read(app.storage); // refused',
    'interface Opener { readonly queries: unknown }\nconst read = (from: Opener) => from.queries;',
  ),
  'a field with a type of the file': routes(
    'const storage = app.storage;\nread({ storage }); // refused\nread({ storage: app.storage }); // refused',
    `interface Opener { readonly storage: { readonly queries: unknown } }
const read = (from: Opener) => from.storage.queries;`,
  ),
  'an argument of any type': routes(
    'read(app.storage); // refused',
    'const read = <T>(from: T) => (from as { queries: unknown }).queries;',
  ),
  'an object of any type': routes(
    'read({ a: app.storage }); // refused',
    'const read = <T>(from: T) => (from as { a: { queries: unknown } }).a.queries;',
  ),
  'an assertion': routes('void (app.storage as { queries: unknown }).queries; // refused'),
  'an assertion in two steps': routes('void (app.storage as unknown as { queries: unknown }).queries; // refused'),
  'an answer with a type of the file': routes(
    'void app;',
    'export const give = (app: App): { queries: unknown } => app.storage; // refused',
  ),
  'the application under another type': routes(
    'const open: Opener = app; // refused\nvoid open;',
    'interface Opener { readonly storage: { readonly queries: unknown } }',
  ),
  'the application of any type': routes('const all: unknown = app; // refused\nvoid all;'),
  'an object under another type': routes(
    'const all = { a: app.storage };\nread(all); // refused',
    'const read = (from: { a: { queries: unknown } }) => from.a.queries;',
  ),
  'a list under another type': routes(
    'const all = [app.storage];\nread(all); // refused',
    'const read = (from: { queries: unknown }[]) => from[0]?.queries;',
  ),
  'a function under another type': routes(
    'void given(app);\nconst give: Give = given; // refused\nvoid give;',
    'type Give = (app: App) => { queries: unknown };\nconst given = (app: App) => app.storage;',
  ),
  'a class of the file': routes(
    'void new Kept(app.storage).kept.queries; // refused',
    "class Kept {\nreadonly kept: App['storage'];\nconstructor(from: App['storage']) { this.kept = from; }\n}",
  ),
  'the open transaction': routes('void app.storage.transaction(() => Promise.resolve()); // refused'),
};

const accepted = {
  'handing over': routes(`const { storage, database } = app;
  const late = storage.replica;
  void [new UserService(app.storage), new UserService(storage), new UserService(late), database];`),
  'handing over in a function': routes(
    'void build(app.storage);',
    "const build = (from: App['storage']): UserService => new UserService(from);",
  ),
  'the sessions of the framework': routes(
    'void new DatabaseSessions(app.database);',
    "import { DatabaseSessions } from '@orbel/framework';",
  ),
  'the application, given on': routes(
    'void [build(app), build2({ app })];',
    `const build = ({ storage }: App): UserService => new UserService(storage);
const build2 = (from: { app: App }): UserService => build(from.app);`,
  ),
  'a table of another thing': routes(
    'const page = { table: () => 1, queries: [] };\nvoid [page.table(), page.queries];',
  ),
};

const cases = { ...refused, ...accepted };
const lines = await linesOf(cases);

test.each(Object.keys(cases))('in one file, %s', (name) => {
  expect(lines.refused[name]).toEqual(lines.marked[name]);
});
