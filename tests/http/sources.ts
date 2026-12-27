import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { route, type RouteList } from '../../src/routing/index.ts';

/** A function of a domain, that gives this. */
export function giving(given: unknown): () => unknown {
  return () => given;
}

/** Routes with this path alone. */
export function routesAt(path: string): RouteList {
  return [route.get(path).handle(() => new Response())];
}

const imported = `import { giving, routesAt } from '${import.meta.filename}';\n`;

/** The code of a function that gives one route, whose path is this one. */
export function entry(name: string, path: string): string {
  return `${imported}export const ${name} = giving(routesAt('${path}'));\n`;
}

/** The code of a function that gives no job. */
export function jobs(name: string): string {
  return `${imported}export const ${name} = giving([]);\n`;
}

/** A folder `src/` with these files, by path from it. */
export function sourceWith(files: Readonly<Record<string, string>>): string {
  const source = join(mkdtempSync(join(tmpdir(), 'orbel-')), 'src');

  mkdirSync(source);
  Object.entries(files).forEach(([path, code]) => {
    mkdirSync(dirname(join(source, path)), { recursive: true });
    writeFileSync(join(source, path), code);
  });

  return source;
}
