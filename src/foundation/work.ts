import { type App, serveDomains } from '../http/index.ts';
import { close } from './run.ts';
import { Stop } from './stop.ts';

/** Waits for a work, for so many milliseconds. Says whether it ended. */
async function endsWithin(work: Promise<void>, milliseconds: number): Promise<boolean> {
  const late = Promise.withResolvers<boolean>();
  const timer = setTimeout(late.resolve, milliseconds, false);

  try {
    return await Promise.race([work.then(() => true), late.promise]);
  } finally {
    clearTimeout(timer);
  }
}

// Says whether the last job ended.
async function workUntil(asked: Promise<void>, app: App): Promise<boolean> {
  const { logger, config } = app;
  const stopping = new AbortController();

  await app.open();

  const working = app.worker().run(stopping.signal);

  logger.info('working');
  await Promise.race([asked, working]);
  logger.info('shutting down');
  stopping.abort();

  return endsWithin(working, config.timeouts.shutdown * 1000);
}

/**
 * Runs the background jobs, with those of the domains of a folder, one at a time, until the process gets a SIGINT or a
 * SIGTERM. The job in progress then has `SHUTDOWN_TIMEOUT` seconds to end. One that is cut there, as an error that
 * nobody caught, exits with the code 1.
 */
export async function work(app: App, source: string): Promise<void> {
  const stop = new Stop(app.logger);

  try {
    await serveDomains(app, source);

    const hasEnded = await workUntil(stop.asked(), app);

    if (!hasEnded) {
      app.logger.warn('the job in progress is cut: it runs again at the end of its lease');
    }

    if (!hasEnded || stop.hasFailed) {
      process.exit(1);
    }
  } finally {
    await close(app);
    stop.release();
  }
}
