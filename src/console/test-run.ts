import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

const settingsFile = '.env.test';

const words = [
  `--env-file=${settingsFile}`,
  '--test',
  '--test-timeout=60000',
  '--experimental-test-coverage',
  '--test-coverage-include={src,bootstrap,database}/**/*.ts',
  '--test-coverage-lines=100',
  '--test-coverage-functions=100',
];

// What the tests read: Node.js gives a variable of the process before the one of the file.
function databaseUrl(root: string): string {
  const path = join(root, settingsFile);
  const settings = existsSync(path) ? parseEnv(readFileSync(path, 'utf8')) : {};

  return process.env['DATABASE_URL'] ?? settings['DATABASE_URL'] ?? 'sqlite:';
}

/**
 * The words that give the tests of the project to Node.js. On a server, the files share one database, that each test
 * erases: they run in turn. With SQLite, each test has its own in memory, and the files run together.
 */
export function testRun(root: string): readonly string[] {
  const turns = databaseUrl(root).startsWith('sqlite:') ? [] : ['--test-concurrency=1'];

  return [...words, ...turns, 'tests/**/*.test.ts'];
}
