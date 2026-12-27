import type { JobHandlers, Routes } from './app.ts';
import { exportsOf } from './files.ts';

/** A function that a file at the root of a domain exports, by what its name says: `usersRoutesV2`. */
export interface Entry {
  readonly kind: string;
  readonly version: number;
  readonly name: string;
  readonly give: Routes & JobHandlers;
}

// Version 1 has no suffix: `V0`, `V1` and `V02` are no version. The version comes last: `usersV2Routes`, taken for the
// first one, would be public.
function named(kinds: string): RegExp {
  return new RegExp(`^[a-z]\\w*?(?<!V\\d+)(${kinds})(?:V([2-9]|[1-9]\\d+))?$`);
}

// The functions that each file exports, and nothing else: a name almost right would leave routes out without a word.
// The jobs of a domain are declared once, whatever its versions.
const shapes = {
  module: { pattern: named('Module|Jobs(?=$)'), example: 'ordersModule, ordersModuleV2 or ordersJobs' },
  routes: { pattern: named('Routes'), example: 'usersRoutes or usersRoutesV2' },
  jobs: { pattern: named('Jobs(?=$)'), example: 'usersJobs' },
};

/** The role of a file that the core reads. */
export type EntryRole = keyof typeof shapes;

function isFunction(exported: unknown): exported is Entry['give'] {
  return typeof exported === 'function';
}

/** The entries that a file of a domain exports. Throws for a function whose name says nothing to the core. */
export async function entriesIn(path: string, role: EntryRole): Promise<readonly Entry[]> {
  const { pattern, example } = shapes[role];
  const functions = Object.entries(await exportsOf(path)).flatMap(([name, give]) =>
    isFunction(give) ? [{ name, give }] : [],
  );

  if (functions.length === 0) {
    throw new TypeError(`${path} exports no function that Orbel serves: name it ${example}.`);
  }

  return functions.map(({ name, give }) => {
    const [, kind, version = 1] = pattern.exec(name) ?? [];

    if (kind === undefined) {
      throw new TypeError(`${path} exports ${name}, that Orbel does not serve: name it ${example}, or move it out.`);
    }

    return { kind, version: Number(version), name, give };
  });
}
