import { Ajv2020 } from 'ajv/dist/2020.js';
import { expect } from 'bun:test';

import type { ErrorRecord } from '../../src/log/failure.ts';
import type { LogFields } from '../../src/log/index.ts';
import schema from './contract/log-line.schema.json' with { type: 'json' };

/** A line of the contract. */
export interface Line {
  readonly time: string;
  readonly level: string;
  readonly message: string;
  readonly service: string;
  readonly environment: string;
  readonly version: string;
  readonly request_id: string | null;
  readonly trace_id: string | null;
  readonly method: string | null;
  readonly route: string | null;
  readonly status: number | null;
  readonly milliseconds: number | null;
  readonly origin: string | null;
  readonly error: ErrorRecord | null;
  readonly fields: LogFields | null;
}

// The schema is the one of docs/architecture/log-format in orbelhq/.github.
const isConform = new Ajv2020({ strictTypes: false }).compile(schema);

/** Reads a line, once it is checked against the schema of the contract. */
export function readLine(written = ''): Line {
  const line = JSON.parse(written) as Line;

  isConform(line);
  expect(isConform.errors ?? []).toEqual([]);
  expect(written.indexOf('\n')).toBe(written.length - 1);

  return line;
}

/** The messages of lines, each checked. */
export function messagesOf(lines: readonly string[]): readonly string[] {
  return lines.map((line) => readLine(line).message);
}
