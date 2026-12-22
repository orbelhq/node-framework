import { type Command, onApi } from './command.ts';

/** The commands of the cache of the API. */
export const cacheCommands: readonly Command[] = [
  {
    name: 'cache clear',
    description: 'Remove every entry of the cache, the sessions included (CACHE_PATH)',
    run: onApi(async ({ cache }) => {
      await cache.clear();

      return { value: { cleared: true }, text: 'Cache cleared.' };
    }),
  },
];
