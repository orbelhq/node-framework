import { relative, sep } from 'node:path';

/** What a file of a project is to the storage, by its path. */
export type Role =
  'application' | 'domain' | 'entry' | 'free' | 'infrastructure' | 'interfaces' | 'outside' | 'service';

const named = (role: string): string => `^src/[^/]+/([^/]+\\.)?(${role})\\.ts$`;

// The first that holds names the role: `interfaces/order.routes.ts` declares the routes, as `order.routes.ts` does.
const roles: readonly (readonly [RegExp, Role])[] = [
  [/(^|\/)node_modules\/|^(\.\.|\/|[A-Za-z]:)/, 'outside'],
  [/^bootstrap\//, 'entry'],
  [/^src\/[^/]+\/interfaces\/(.+\/)?([^/]+\.)?routes\.ts$/, 'entry'],
  [/^src\/[^/]+\/interfaces\//, 'interfaces'],
  [/^src\/[^/]+\/domain\//, 'domain'],
  [/^src\/[^/]+\/application\//, 'application'],
  [/^src\/[^/]+\/infrastructure\/([^/]+\.)?jobs?\.ts$/, 'entry'],
  [/^src\/[^/]+\/infrastructure\//, 'infrastructure'],
  [new RegExp(named('routes|module|webhooks|jobs?')), 'entry'],
  [new RegExp(named('controller|params|response')), 'interfaces'],
  [new RegExp(named('service')), 'service'],
];

/** The files of a project, by what they are to the storage. */
export class Files {
  readonly #root: string;

  constructor(root: string) {
    this.#root = root;
  }

  roleOf(file: string): Role {
    const path = this.#pathOf(file);

    return roles.find(([pattern]) => pattern.test(path))?.[1] ?? 'free';
  }

  /** The folder of `src/` that holds the file, `undefined` for a file outside of the domains. */
  domainOf(file: string): string | undefined {
    return /^src\/([^/]+)\//.exec(this.#pathOf(file))?.[1];
  }

  #pathOf(file: string): string {
    return relative(this.#root, file).split(sep).join('/');
  }
}
