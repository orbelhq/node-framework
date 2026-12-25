import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'bun:test';

test('a test that Git started in a hook does not know its repository', () => {
  const folder = mkdtempSync(join(tmpdir(), 'orbel-'));
  const read = 'console.log(process.env.GIT_DIR, process.env.GIT_INDEX_FILE, process.env.KEPT)';
  const { stdout } = spawnSync(process.execPath, ['--preload', './tests/git.ts', '-e', read], {
    env: { ...process.env, GIT_DIR: folder, GIT_INDEX_FILE: join(folder, 'index'), KEPT: 'kept' },
    encoding: 'utf8',
  });

  expect(stdout).toBe('undefined undefined kept\n');
});
