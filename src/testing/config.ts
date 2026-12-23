import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type Config, createConfig } from '../config/index.ts';

/**
 * The settings of an API under test, over the defaults: its database, its cache and its uploads are its own, so that no
 * test sees what another one or the running API keeps.
 */
export function testConfig(settings: Partial<Config> = {}): Config {
  const folder = join(tmpdir(), `orbel-${randomUUID()}`);

  return createConfig({
    databaseUrl: 'sqlite::memory:',
    cachePath: join(folder, 'cache'),
    uploadPath: join(folder, 'uploads'),
    ...settings,
  });
}
