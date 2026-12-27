import { expect, test } from 'bun:test';

import { type Files, linesOf } from '../typed.ts';
import { routes, users } from '../users.ts';

const queries = `import type { Database } from '@orbel/framework/database';
import { User } from './user.ts';
export class UserQueries {
  constructor(readonly database: Database) {}
  late(): unknown { return this.database.queries.selectFrom('users').list; }
}
export const lateUsers = (database: Database) => database.queries.selectFrom('users').first({});
export const names = async (database: { queries: unknown }) => database.queries;`;
const controller = (body: string, before = ''): string => `import type { App } from '@orbel/framework';
import type { UserService } from './user.service.ts';
${before}
export class UserController {
  readonly #service: UserService;
  constructor(service: UserService) { this.#service = service; }
  read(app: App): unknown {
${body}
    return [app, this.#service];
  }
}`;
const importing = (names: string, body: string): Files => ({
  'src/users/user.queries.ts': queries,
  ...routes(body, `import { ${names} } from './user.queries.ts';`),
});

const refused = {
  'a class of queries beside the service': importing(
    'UserQueries',
    'void new UserQueries(app.database).late(); // refused',
  ),
  'a function of queries': importing('lateUsers', 'void lateUsers(app.database); // refused'),
  'a function of queries, not called': importing('lateUsers', 'const list = lateUsers; // refused\nvoid [app, list];'),
  'a function that hides what it takes': importing('names', 'void names(app.database); // refused'),
  'queries under another name': {
    'src/users/user.reads.ts': "export { lateUsers as read } from './user.queries.ts';",
    'src/users/user.queries.ts': queries,
    ...routes('void read(app.database); // refused', "import { read } from './user.reads.ts';"),
  },
  'queries behind two files': {
    'src/users/user.reads.ts': `import type { App } from '@orbel/framework';
import { lateUsers } from './user.queries.ts';
export const read = (app: App) => ask(app);
const ask = (app: App): unknown => (app.config ? lateUsers(app.database) : read(app));`,
    'src/users/user.queries.ts': queries,
    ...routes('void read(app); // refused', "import { read } from './user.reads.ts';"),
  },
  'a function that a constant keeps': {
    'src/users/user.reads.ts': `import type { App } from '@orbel/framework';
const reading = () => (app: App) => app.database.queries;
export const read = reading();`,
    ...routes('void read(app); // refused', "import { read } from './user.reads.ts';"),
  },
  'a controller': users({
    'src/users/user.controller.ts': controller('const rows = app.database; // refused\nvoid rows;'),
  }),
  'a controller that receives it': users({
    'src/users/user.controller.ts': controller(
      '',
      `const rows = (
  { database }: App, // refused
) => database;`,
    ),
  }),
  'params and response': users({
    'src/users/user.params.ts': `import type { App } from '@orbel/framework';
export const of = (app: App) => app.database; // refused`,
    'src/users/user.response.ts': `import type { App } from '@orbel/framework';
export const of = (app: App) => app.database; // refused`,
  }),
  'a job': users({
    'src/users/user.jobs.ts': `import type { App } from '@orbel/framework';
export const of = (app: App) => { const rows = app.database; return rows.queries; // refused
};`,
  }),
  'the bootstrap': {
    'bootstrap/app.ts': `import { App, type Config } from '@orbel/framework';
export const app = (config: Config) => { const { database } = new App(config);
return database.queries; // refused
};`,
    'bootstrap/middleware/audit.ts': `import type { App } from '@orbel/framework';
export const audit = (app: App) => { const rows = app.database;
return rows.queries; // refused
};`,
  },
  'a service that shows its table': users({
    'src/users/user.service.ts': `import type { Database } from '@orbel/framework/database';
export class UserService {
  readonly table: Database['queries']; // refused
  readonly #kept: Database;
  private readonly own: Database;
  constructor(database: Database) { this.#kept = database; this.own = database; this.table = database.queries; }
  get storage() { return this.#kept; } // refused
  open(): Database['queries'] { return this.table; } // refused
  async wait() { return this.own; } // refused
  lend(work: (table: Database['queries']) => void): void { work(this.table); } // refused
  static of(database: Database) { return database.queries; } // refused
  find(id: number) { return this.#own().selectFrom('users').where('id', '=', id).selectAll().executeTakeFirst(); }
  #own() { return this.table; }
}
export const open = (database: Database) => database.queries.selectFrom('users'); // refused`,
  }),
  'the queries of another domain': {
    ...users({ 'src/users/user.queries.ts': queries }),
    'src/orders/order.service.ts': `import type { Database } from '@orbel/framework/database';
import { lateUsers } from '../users/user.queries.ts';
import { UserService } from '../users/user.service.ts';
export class OrderService {
  readonly #users: UserService;
  constructor(readonly name: string, database: Database) { this.#users = new UserService(database);
    void lateUsers(database); // refused
  }
  find(id: number) { return this.#users.find(id); }
}`,
  },
};

const accepted = {
  'a function that only builds': {
    'src/users/user.build.ts': `import type { App } from '@orbel/framework';
import { UserService } from './user.service.ts';
export const build = ({ database }: App) => new UserService(database);`,
    ...routes('void build(app).find(1);', "import { build } from './user.build.ts';"),
  },
  'the queries of the service': users({
    'src/users/user.queries.ts': queries,
    'src/users/user.service.ts': `import type { Database } from '@orbel/framework/database';
import { lateUsers, UserQueries } from './user.queries.ts';
export class UserService {
  readonly #queries: UserQueries;
  readonly #database: Database;
  constructor(database: Database) { this.#database = database; this.#queries = new UserQueries(database); }
  late() { return [lateUsers(this.#database), this.#queries.late()]; }
}`,
  }),
  'a controller that calls its service': users({
    'src/users/user.controller.ts': controller('void this.#service.find(1);'),
  }),
};

const cases = { ...refused, ...accepted };
const lines = await linesOf(cases);

test.each(Object.keys(cases))('from file to file, %s', (name) => {
  expect(lines.refused[name]).toEqual(lines.marked[name]);
});
