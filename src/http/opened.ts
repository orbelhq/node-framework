import type { RouteList } from '../routing/index.ts';
import type { App, JobHandlers } from './app.ts';
import type { Domain } from './domains.ts';
import type { Versions } from './version.ts';

interface Answer {
  readonly version: number;
  readonly routes: RouteList;
}

/** The domains of an application. Each entry is called once, whatever the number of versions that it answers in. */
export class OpenedDomains {
  /** The functions of their jobs. */
  readonly jobs: readonly JobHandlers[];
  /** Their entries whose version is not open yet: `users.usersRoutesV2`. */
  readonly pending: readonly string[];
  readonly #answers: readonly (readonly Answer[])[];

  /** Calls the entries of the versions that are open. */
  constructor(app: App, domains: readonly Domain[], versions: Versions) {
    const { last } = versions;

    if (domains.length > 0) {
      versions.refuseClosed();
    }

    this.jobs = domains.flatMap(({ jobs }) => jobs.map(({ give }) => give));
    this.pending = domains.flatMap((domain) =>
      domain.entries.filter(({ version }) => version > last).map(({ name }) => `${domain.name}.${name}`),
    );
    this.#answers = domains.map(({ entries }) =>
      entries.filter(({ version }) => version <= last).map(({ version, give }) => ({ version, routes: give(app) })),
    );
  }

  /** The routes of a version: for each domain, those of its last entry until this version. */
  routesOf(number: number): RouteList {
    return this.#answers.map((own) => own.findLast(({ version }) => version <= number)?.routes ?? []);
  }
}
