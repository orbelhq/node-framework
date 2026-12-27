import { type Config, createConfig } from '../../src/config/index.ts';
import { Database } from '../../src/database/index.ts';
import { Failures } from '../../src/http/failure.ts';
import { Problems } from '../../src/http/problems.ts';
import { Log } from '../../src/log/index.ts';

const memory = new Database('sqlite::memory:');

/** The failures of an API on a database, that write their lines in a list. */
export function failuresOf(lines: string[], settings: Partial<Config> = {}, database = memory): Failures {
  const config = createConfig({ ...settings, writeLog: (line) => lines.push(line) });

  return new Failures({ config, database, logger: new Log(config), problems: new Problems() });
}
