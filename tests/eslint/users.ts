import type { Files } from './typed.ts';

/** The service of `users`, which opens its table. */
export const service = `import type { Storage, Table } from '@orbel/framework/data';
import { User } from './user.ts';
export class UserService {
  readonly #table: Table<User>;
  constructor(storage: Storage) { this.#table = storage.table('users', User); }
  find(id: number): Promise<User> { return this.#table.find(id); }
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
