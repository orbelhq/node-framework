import { expect, test } from 'bun:test';

import { Handover } from '../../src/eslint/handover.ts';
import { Files } from '../../src/eslint/roles.ts';
import { Stores } from '../../src/eslint/stores.ts';
import { valuesIn } from '../../src/eslint/syntax.ts';
import { ReadProject } from './typed.ts';
import { model, service } from './users.ts';

const path = 'src/users/user.routes.ts';

/** The values of one line of code that break the handover of the database. */
function brokenIn(line: string): readonly string[] {
  const code = `import type { App } from '@orbel/framework';
import { UserService } from './user.service.ts';
interface Rows { readonly queries: unknown }
declare const app: App;
const rest = (...all: unknown[]) => all;
const take = (...all: App['database'][]) => all;
const read = (rows: Rows) => rows;
const say = (one: unknown) => one;
${line}`;
  const project = new ReadProject({ [path]: code, 'src/users/user.service.ts': service, 'src/users/user.ts': model });
  const files = new Files(project.root);
  const stores = new Stores(project.checker, files);
  const handover = new Handover(project.checker, files, stores.givenOf);
  const last = project.fileAt(path).statements.at(-1);

  return (last === undefined ? [] : valuesIn(last))
    .filter((node) => handover.isBroken(node))
    .map((node) => node.getText());
}

test.each([
  ['app.database.replica.queries;', ['app.database.replica']],
  ['const { replica: late, queries: q } = app.database;', ['q']],
  ['const { replica } = app.database;', []],
  ['const [{ queries }] = [app.database];', ['queries']],
  ['const { queries }: Rows = app.database;', ['app.database']],
  ['read(app.database);', ['app.database']],
  ['rest(app.database);', ['app.database']],
  ['say([app.database]);', ['app.database']],
  ['const rows: Rows = app.database;', ['app.database']],
  ['app.database as Rows;', ['app.database']],
  ['new UserService(app.database.replica);', []],
  ['take(app.database, app.database);', []],
  ['console.log(app.database);', []],
  ['const kept = [app.database];', []],
])('%s breaks it by %p', (line, broken) => {
  expect(brokenIn(line)).toEqual(broken);
});
