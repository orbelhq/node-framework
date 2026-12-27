import { expect, test } from 'bun:test';
import { Readable } from 'node:stream';

import { App } from '../../src/http/index.ts';
import { testConfig } from '../../src/testing/index.ts';
import { runLine } from '../../src/console/console.ts';
import { CommandTools } from '../../src/console/mcp.ts';

const build = (): App => new App(testConfig());

/** What `orbel mcp` answers to the lines, each one parsed. */
async function answersTo(...lines: readonly string[]): Promise<readonly unknown[]> {
  const printed: string[] = [];
  const print = (text: string): unknown => printed.push(text);
  const input = Readable.from(lines.map((line) => `${line}\n`));

  expect(
    await runLine({ root: '.', source: import.meta.dirname, build, input }, ['mcp'], { print, printError: print }),
  ).toBe(0);

  return printed.map((line): unknown => JSON.parse(line));
}

function request(method: string, params: object = {}): string {
  return JSON.stringify({ jsonrpc: '2.0', id: 1, method, params });
}

test('an agent opens the server, and sees the commands that it may run', async () => {
  const note = '{"jsonrpc":"2.0","method":"notifications/initialized"}';
  const [opened, listed, ...others] = await answersTo(request('initialize'), note, request('tools/list'));

  expect(opened).toHaveProperty('result.serverInfo.name', 'orbel');
  expect(listed).toHaveProperty(
    'result.tools',
    ['check', 'openapi', 'routes'].map((name) => expect.objectContaining({ name }) as unknown),
  );
  expect(others).toEqual([]);
});

test('a call gives the JSON of its command', async () => {
  const [answer] = await answersTo(request('tools/call', { name: 'routes' }));

  expect(answer).toMatchObject({ result: { isError: false, structuredContent: { routes: [] } } });
});

test('a command that no agent may run, and a line that is not JSON, are errors', async () => {
  expect(await answersTo(request('tools/call', { name: 'db seed' }), '{')).toMatchObject([
    { id: 1, error: { code: -32602 } },
    { id: null, error: { code: -32700 } },
  ]);
});

test('a command that fails says so to the agent', async () => {
  const routes = { name: 'routes', description: '', tool: true, run: () => ({ value: {}, text: '' }) } as const;
  const tools = new CommandTools([routes], (_words, { print }) => {
    print('{"error":"no"}');

    return Promise.resolve(1);
  });

  expect(await tools.call('routes')).toMatchObject({ isError: true, structuredContent: { error: 'no' } });
});
