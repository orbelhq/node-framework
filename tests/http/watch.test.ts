import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { expect, test } from 'bun:test';

const database = new URL('../../src/database/index.ts', import.meta.url).href;
const program = `import { Database } from '${database}';

console.log(await new Database('sqlite::memory:').ping().then(() => 'answers', String));
`;

test('SQLite answers in a process that watches its files', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'orbel-')), 'main.ts');

  writeFileSync(file, program);

  const watcher = spawn(process.execPath, ['--watch', file], { stdio: ['ignore', 'pipe', 'ignore'] });
  const [line] = (await once(createInterface({ input: watcher.stdout }), 'line')) as unknown[];

  watcher.kill();
  expect(line).toBe('answers');
});
