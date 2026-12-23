// Runs the tests of `bun test` on Node.js, where the projects run: `node --import ./servers/bun/register.ts --test`.
import { registerHooks } from 'node:module';

registerHooks({
  resolve: (specifier, context, next) =>
    next(specifier === 'bun:test' ? new URL('test.ts', import.meta.url).href : specifier, context),
});
