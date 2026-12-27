import type { Access } from '../database/index.ts';
import { docsPage, docsScript } from '../docs/index.ts';
import type { Exchange } from '../routing/index.ts';
import type { App } from './app.ts';
import type { Failures } from './failure.ts';
import { healthy, readiness, Readiness } from './probes.ts';
import { uncached } from './reply.ts';

/** What the framework answers itself, before the middlewares. */
export type EntryPoint = (exchange: Exchange) => Response | Promise<Response>;

function debugEntryPoints(app: App): readonly (readonly [path: string, read: EntryPoint])[] {
  const { name, version } = app.config;

  return [
    ['/openapi.json', () => uncached(app.openapi())],
    ['/docs/client.js', docsScript],
    ['/docs', () => docsPage({ title: name, version }, app.endpoints)],
  ];
}

/** The entry points of an application, by path: its probes, and its documents in debug only. */
export function entryPointsOf(app: App, failures: Failures): ReadonlyMap<string, EntryPoint> {
  const ready = new Readiness(() => app.open());
  const accessOf = async (): Promise<Access | undefined> => {
    await ready.check();

    return app.database.access;
  };

  return new Map([
    ['/health', healthy],
    ['/ready', (exchange: Exchange) => readiness(failures, exchange, accessOf)],
    ...(app.config.debug ? debugEntryPoints(app) : []),
  ]);
}
