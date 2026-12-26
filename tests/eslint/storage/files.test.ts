import { expect, test } from 'bun:test';

import { type Files, linesOf } from '../typed.ts';
import { routes, users } from '../users.ts';

const queries = `import type { Storage } from '@orbel/framework/data';
import { User } from './user.ts';
export class UserQueries {
  constructor(readonly storage: Storage) {}
  late(): unknown { return this.storage.table('users', User).list; }
}
export const lateUsers = (storage: Storage) => storage.table('users', User).first({});
export const names = async (storage: { queries: unknown }) => storage.queries;`;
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
    'void new UserQueries(app.storage).late(); // refused',
  ),
  'a function of queries': importing('lateUsers', 'void lateUsers(app.storage); // refused'),
  'a function of queries, not called': importing('lateUsers', 'const list = lateUsers; // refused\nvoid [app, list];'),
  'a function that hides what it takes': importing('names', 'void names(app.storage); // refused'),
  'queries under another name': {
    'src/users/user.reads.ts': "export { lateUsers as read } from './user.queries.ts';",
    'src/users/user.queries.ts': queries,
    ...routes('void read(app.storage); // refused', "import { read } from './user.reads.ts';"),
  },
  'queries behind two files': {
    'src/users/user.reads.ts': `import type { App } from '@orbel/framework';
import { lateUsers } from './user.queries.ts';
export const read = (app: App) => ask(app);
const ask = (app: App): unknown => (app.config ? lateUsers(app.storage) : read(app));`,
    'src/users/user.queries.ts': queries,
    ...routes('void read(app); // refused', "import { read } from './user.reads.ts';"),
  },
  'a function that a constant keeps': {
    'src/users/user.reads.ts': `import type { App } from '@orbel/framework';
const reading = () => (app: App) => app.storage.queries;
export const read = reading();`,
    ...routes('void read(app); // refused', "import { read } from './user.reads.ts';"),
  },
  'a controller': users({
    'src/users/user.controller.ts': controller('const rows = app.storage; // refused\nvoid rows;'),
  }),
  'a controller that receives it': users({
    'src/users/user.controller.ts': controller(
      '',
      `const rows = (
  { storage }: App, // refused
) => storage;`,
    ),
  }),
  'params and response': users({
    'src/users/user.params.ts': `import type { App } from '@orbel/framework';
export const of = (app: App) => app.database; // refused`,
    'src/users/user.response.ts': `import type { App } from '@orbel/framework';
export const of = (app: App) => app.storage; // refused`,
  }),
  'a job': users({
    'src/users/user.jobs.ts': `import type { App } from '@orbel/framework';
export const of = (app: App) => { const rows = app.storage; return rows.queries; // refused
};`,
  }),
  'the bootstrap': {
    'bootstrap/app.ts': `import { App, type Config } from '@orbel/framework';
export const app = (config: Config) => { const { database } = new App(config);
return database.queries; // refused
};`,
    'bootstrap/middleware/audit.ts': `import type { App } from '@orbel/framework';
export const audit = (app: App) => { const rows = app.storage;
return rows.queries; // refused
};`,
  },
  'a service that shows its table': users({
    'src/users/user.service.ts': `import type { Storage, Table } from '@orbel/framework/data';
import { User } from './user.ts';
export class UserService {
  readonly table: Table<User>; // refused
  readonly #kept: Storage;
  private readonly own: Storage;
  constructor(storage: Storage) { this.#kept = storage; this.own = storage; this.table = storage.table('users', User); }
  get storage() { return this.#kept; } // refused
  open(): Table<User> { return this.table; } // refused
  async wait() { return this.own; } // refused
  lend(work: (table: Table<User>) => void): void { work(this.table); } // refused
  static of(storage: Storage) { return storage.queries; } // refused
  find(id: number) { return this.#own().find(id); }
  #own() { return this.table; }
}
export const open = (storage: Storage) => storage.table('users', User); // refused`,
  }),
  'the queries of another domain': {
    ...users({ 'src/users/user.queries.ts': queries }),
    'src/orders/order.service.ts': `import type { Storage } from '@orbel/framework/data';
import { lateUsers } from '../users/user.queries.ts';
import { UserService } from '../users/user.service.ts';
export class OrderService {
  readonly #users: UserService;
  constructor(readonly name: string, storage: Storage) { this.#users = new UserService(storage);
    void lateUsers(storage); // refused
  }
  find(id: number) { return this.#users.find(id); }
}`,
  },
};

const accepted = {
  'a function that only builds': {
    'src/users/user.build.ts': `import type { App } from '@orbel/framework';
import { UserService } from './user.service.ts';
export const build = ({ storage }: App) => new UserService(storage);`,
    ...routes('void build(app).find(1);', "import { build } from './user.build.ts';"),
  },
  'the queries of the service': users({
    'src/users/user.queries.ts': queries,
    'src/users/user.service.ts': `import type { Storage } from '@orbel/framework/data';
import { lateUsers, UserQueries } from './user.queries.ts';
export class UserService {
  readonly #queries: UserQueries;
  readonly #storage: Storage;
  constructor(storage: Storage) { this.#storage = storage; this.#queries = new UserQueries(storage); }
  late() { return [lateUsers(this.#storage), this.#queries.late()]; }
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
