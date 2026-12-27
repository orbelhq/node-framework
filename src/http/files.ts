import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** What a file of a project exports, by name. The files of its folders are known when the API starts. */
export async function exportsOf(path: string): Promise<Readonly<Record<string, unknown>>> {
  return (await import(pathToFileURL(resolve(path)).href)) as Readonly<Record<string, unknown>>;
}
