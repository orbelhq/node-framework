import { BrokenRule } from '../problem/index.ts';
import type { Origin } from './line.ts';
import { chainOf } from './failure.ts';
import { placeOf, placesIn } from './places.ts';

/** What the core knows of an error that it caught. */
export interface Caught {
  readonly error: unknown;
  /** Whether it left code that the core had called: a handler, a job, a middleware, a check. */
  readonly isCalled: boolean;
}

const core = new URL('..', import.meta.url).href;

function hasCode(error: unknown): boolean {
  return error instanceof Error && 'code' in error && Boolean(error.code);
}

// The system names the call that failed, `fetch` has codes of its own, and a delay that ended has this name.
function isOutside(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const { syscall, code } = error as NodeJS.ErrnoException;

  return syscall !== undefined || error.name === 'TimeoutError' || String(code).startsWith('UND_ERR_');
}

/** Whose code each place is, without those of the libraries, of Node.js and of what is out of the project. */
function ownersOf(error: Error, root: string): readonly Origin[] {
  const own = placeOf(core, root);

  return placesIn(error, root).flatMap((place): readonly Origin[] => {
    if (place.startsWith(own)) {
      return ['orbel'];
    }

    return /^(\.\.\/|node:|\/)|(^|\/)node_modules\//.test(place) ? [] : ['product'];
  });
}

// What the core was given may be wrong, and a code is what a database or the system said.
function isDoubtful(chain: readonly unknown[], isCalled: boolean): boolean {
  return isCalled || chain.some(hasCode);
}

/** Whose code an error comes from, when nothing outside explains it: that of its first place. */
function ownerOf(error: unknown, root: string): Origin {
  const [first = 'unknown', ...others] = error instanceof Error ? ownersOf(error, root) : [];

  // Below code of the project, the core may fail because of what it was given.
  return first === 'orbel' && others.includes('product') ? 'unknown' : first;
}

/**
 * Where an error comes from, for a project whose folder is `root`. When in doubt it is `unknown`: an error that starts
 * inside the core while the project calls it may be a wrong argument, and one with a code says what a database or the
 * system refused.
 */
export function originOf({ error, isCalled }: Caught, root: string): Origin {
  if (error instanceof BrokenRule) {
    return 'product';
  }

  const chain = chainOf(error);
  const owner = chain.some(isOutside) ? 'unknown' : ownerOf(error, root);

  return owner === 'orbel' && isDoubtful(chain, isCalled) ? 'unknown' : owner;
}
