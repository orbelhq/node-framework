// An error that nobody caught, in a process of its own, as it ends with it.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { test } from 'node:test';

const program = `
import { App, createConfig, route, run } from '@orbel/framework';

const app = new App(createConfig({ port: 0, databaseUrl: 'sqlite::memory:' }));
const wait = () => new Promise((resolve) => setTimeout(resolve, 200));

app.routes(() => [
  route.get('/slow').handle(async () => {
    void Promise.reject(new Error('nobody waits'));
    await wait();

    return new Response('done');
  }),
]);
setInterval(() => undefined, 60_000);
await run(app, 'servers/consumer');
`;

interface Line {
  readonly level: string;
  readonly message: string;
  readonly fields: { readonly port: number } | null;
}

await test('a rejection is logged, the request in flight ends, and the process exits with 1', async () => {
  const child = spawn(process.execPath, ['--input-type=module', '--eval', program], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const exited = once(child, 'exit');
  const lines = createInterface({ input: child.stderr })[Symbol.asyncIterator]();
  const read = async (): Promise<Line> => JSON.parse(String((await lines.next()).value)) as Line;
  const { fields } = await read();
  const answer = await fetch(`http://127.0.0.1:${String(fields?.port)}/slow`);
  const { level, message } = await read();

  assert.deepEqual([answer.status, await answer.text()], [200, 'done']);
  assert.deepEqual([level, message], ['error', 'an error that nobody caught stops the process']);
  assert.deepEqual(await exited, [1, null]);
});
