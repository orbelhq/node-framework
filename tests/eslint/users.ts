import type { Files } from './typed.ts';

/** The service of `users`, which reads its table. */
export const service = `import type { Database } from '@orbel/framework/database';
import { found } from '@orbel/framework/data';
import type { User } from './user.ts';
export class UserService {
  readonly #database: Database;
  constructor(database: Database) { this.#database = database; }
  get #tables() { return this.#database.queries.$extendTables<{ users: User }>(); }
  async find(id: number): Promise<User> {
    return found(await this.#tables.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirst());
  }
}`;
/** The model of `users`. */
export const model = `import { z } from 'zod';
export const User = z.object({ id: z.int(), name: z.string() });
export type User = z.infer<typeof User>;`;

/** The domain `users`, flat, with the files of a case over it. */
export function users(files: Files): Files {
  return { 'src/users/user.service.ts': service, 'src/users/user.ts': model, ...files };
}

/** The domain `users`, with these lines in its routes, and others before them. */
export function routes(body: string, before = ''): Files {
  return users({
    'src/users/user.routes.ts': `import type { App } from '@orbel/framework';
import { UserService } from './user.service.ts';
import { User } from './user.ts';
${before}
export function usersRoutes(app: App): unknown {
${body}
  return [UserService, User];
}`,
  });
}
