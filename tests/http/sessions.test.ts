import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

import { Cache } from '../../src/cache/index.ts';
import { SessionOpener } from '../../src/http/sessions.ts';

const Account = z.object({ name: z.string() });
const settings = { sessionLifetime: 60, sessionCookie: false };

function newStore(): Cache {
  return new Cache(mkdtempSync(join(tmpdir(), 'orbel-')));
}

test('the sessions are kept in the store that replaces the first one', async () => {
  const [first, shared] = [newStore(), newStore()];
  const opener = new SessionOpener(settings, first);

  opener.keepIn(shared);

  const { token } = await opener.open(Account).start('7', { name: 'Ada' });

  expect((await new SessionOpener(settings, shared).open(Account).find(token))?.values).toEqual({ name: 'Ada' });
  expect(await new SessionOpener(settings, first).open(Account).find(token)).toBeUndefined();
});

test('the store does not change once sessions were opened', () => {
  const opener = new SessionOpener(settings, newStore());

  opener.open(Account);
  expect(() => {
    opener.keepIn(newStore());
  }).toThrow('call app.sessionStore() before it');
});
