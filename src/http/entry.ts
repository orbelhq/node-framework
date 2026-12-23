import type { Config } from '../config/index.ts';
import { docsPage, docsScript } from '../docs/index.ts';
import type { Exchange, Route } from '../routing/index.ts';
import type { JsonSchema } from '../validation/index.ts';
import { healthy, readiness } from './probes.ts';
import { uncached } from './reply.ts';

/** What the framework answers itself, before the middlewares. */
export type EntryPoint = (exchange: Exchange) => Response | Promise<Response>;

/** What the entry points show of an application. */
export interface Shown {
  readonly config: Config;
  readonly endpoints: readonly Route[];
  openapi(): JsonSchema;
  open(): Promise<void>;
}

function debugEntryPoints(app: Shown): readonly (readonly [path: string, read: EntryPoint])[] {
  const { name, version } = app.config;

  return [
    ['/openapi.json', () => uncached(app.openapi())],
    ['/docs/client.js', docsScript],
    ['/docs', () => docsPage({ title: name, version }, app.endpoints)],
  ];
}

/** The entry points of an application, by path: its probes, and its documents in debug only. */
export function entryPointsOf(app: Shown): ReadonlyMap<string, EntryPoint> {
  return new Map([
    ['/health', healthy],
    ['/ready', (exchange: Exchange) => readiness(app.config, exchange, () => app.open())],
    ...(app.config.debug ? debugEntryPoints(app) : []),
  ]);
}
