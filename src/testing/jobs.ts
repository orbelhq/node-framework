import type { App } from '../http/index.ts';

/**
 * Runs the background jobs that are due, as `orbel jobs work` does, those that they enqueue too, and gives how many:
 * `assert.equal(await runJobs(calls.app), 1)`. It throws for the first one that fails, once its failure is stored. A
 * job of later stays there.
 */
export function runJobs(app: App): Promise<number> {
  return app.worker().runDue();
}
