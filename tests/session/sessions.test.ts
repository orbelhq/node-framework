import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { z } from 'zod';

import type { SessionStore } from '../../src/cache/index.ts';
import { App } from '../../src/http/index.ts';
import { route, type RouteList } from '../../src/routing/index.ts';
import { client, testConfig } from '../../src/testing/index.ts';
import type { Session } from '../../src/session/session.ts';
import { Sessions } from '../../src/session/sessions.ts';

const Account = z.object({ account: z.int() });
const ada = { account: 7 };

type AccountSession = Session<z.infer<typeof Account>>;

/** A store in memory that shows its keys, and may fail to remove one. */
class MemoryStore implements SessionStore {
  readonly entries = new Map<string, unknown>();
  readonly lifetimes: number[] = [];
  failures = 0;

  get(key: string): Promise<unknown> {
    return Promise.resolve(this.entries.get(key));
  }

  set(key: string, value: unknown, seconds: number): Promise<void> {
    this.lifetimes.push(seconds);

    return Promise.resolve(void this.entries.set(key, value));
  }

  delete(key: string): Promise<boolean> {
    if (this.failures > 0) {
      this.failures -= 1;

      return Promise.reject(new Error('no disk'));
    }

    return Promise.resolve(this.entries.delete(key));
  }
}

afterEach(() => {
  setSystemTime();
});

function open(store: SessionStore = new MemoryStore()): Sessions<z.infer<typeof Account>> {
  return new Sessions(Account, { store, lifetime: 60, acceptsCookie: true });
}

test('a token opens its session, and no other text does', async () => {
  const sessions = open();
  const { token, values } = await sessions.start('7', ada);

  expect(token).toMatch(/^[\w-]{43}$/);
  expect(values).toEqual(ada);
  expect((await sessions.find(token))?.values).toEqual(ada);
  expect([await sessions.find(`${token}x`), await sessions.find('')]).toEqual([undefined, undefined]);
});

test('the store never holds the token', async () => {
  const store = new MemoryStore();
  const { token } = await open(store).start('7', ada);

  expect([...store.entries.keys()].join()).toMatch(/^session\.[\da-f]{64}$/);
  expect(JSON.stringify([...store.entries])).not.toContain(token);
});

test('a session ended or rotated opens no more with its old token', async () => {
  const sessions = open();
  const old = await sessions.start('7', ada);
  const session = await sessions.rotate(old);

  expect([session.values, await sessions.find(old.token)]).toEqual([ada, undefined]);
  await sessions.end(session);
  await sessions.end(session);
  expect(await sessions.find(session.token)).toBeUndefined();
});

test('of two rotations at once, one alone gives a new token', async () => {
  const store = new MemoryStore();
  const sessions = open(store);
  const session = await sessions.start('7', ada);
  const outcomes = await Promise.allSettled([sessions.rotate(session), sessions.rotate(session)]);

  expect(outcomes.map(({ status }) => status)).toEqual(['fulfilled', 'rejected']);
  expect(outcomes[1]).toMatchObject({ reason: { status: 401 } });
  expect(store.entries.size).toBe(1);
});

test('every session of an account ends at once, and the next one opens', async () => {
  const store = new MemoryStore();
  const sessions = open(store);
  const [phone, laptop, other] = [
    await sessions.start('7', ada),
    await sessions.start('7', ada),
    await sessions.start('8', ada),
  ];

  await sessions.endAll('7');

  const next = await sessions.start('7', ada);
  const found = [phone, laptop, other, next].map(async ({ token }) => (await sessions.find(token))?.account);

  expect(await Promise.all(found)).toEqual([undefined, undefined, '8', '7']);
  await expect(sessions.rotate(phone)).rejects.toMatchObject({ status: 401 });
  await sessions.endAll('7');
  expect(await sessions.find(next.token)).toBeUndefined();
  expect(JSON.stringify([...store.entries.keys()])).not.toContain('"7"');
});

test('a mark outlives every session, that lasts 400 days at most', async () => {
  const store = new MemoryStore();
  const sessions = new Sessions(Account, { store, lifetime: 1e9, acceptsCookie: true });

  const session = await sessions.start('7', ada);

  await sessions.endAll('7');
  expect(store.lifetimes).toEqual([34_560_000, 34_646_400]);
  expect(sessions.cookie(session)).toContain('Max-Age=34560000;');
});

test('a rotation that fails leaves the old session alone', async () => {
  const store = new MemoryStore();
  const sessions = open(store);
  const session = await sessions.start('7', ada);

  store.failures = 1;
  await expect(sessions.rotate(session)).rejects.toThrow('no disk');
  expect(store.entries.size).toBe(1);
  expect((await sessions.find(session.token))?.values).toEqual(ada);
});

test('values stored with another schema open no session', async () => {
  const store = new MemoryStore();
  const { token } = await open(store).start('7', ada);
  const renamed = z.object({ email: z.string() });

  expect(await new Sessions(renamed, { store, lifetime: 60, acceptsCookie: false }).find(token)).toBeUndefined();
});

test('the cookie lasts as long as the session, and goes when the client signs out', async () => {
  const sessions = open();
  const session = await sessions.start('7', ada);

  expect(sessions.cookie(session)).toStartWith(`__Host-orbel_session=${session.token}; Path=/; Max-Age=60;`);
  expect(sessions.expiredCookie()).toStartWith('__Host-orbel_session=; Path=/; Max-Age=0;');
});

interface Api {
  readonly app: App;
  readonly session: AccountSession;
}

async function newApi(sessionCookie = false): Promise<Api> {
  const app = new App(testConfig({ sessionCookie, sessionLifetime: 60 }));
  const sessions = app.sessions(Account);

  app.version(1, () => accountRoutes(sessions));

  return { app, session: await sessions.start('7', ada) };
}

function accountRoutes(sessions: Sessions<z.infer<typeof Account>>): RouteList {
  return route
    .group('/me')
    .requireSession(sessions)
    .routes((me) => [
      me
        .get('')
        .returns(Account)
        .handle(({ session }) => session.values),
      me
        .post('')
        .body(Account)
        .returns(Account)
        .handle(({ session }) => session.values),
    ]);
}

test('a protected route answers 401 before it reads its input, and gives the session to its handler', async () => {
  const { app, session } = await newApi();
  const post = client(app).post.bind(client(app), '/v1/me');
  const refused = await post('not an object');
  const wrong = await post({}, { Authorization: 'Bearer abc' });
  const answer = await post({ account: 1 }, { Authorization: `Bearer ${session.token}` });

  expect([refused.status, refused.headers.get('WWW-Authenticate')]).toEqual([401, 'Bearer']);
  expect([wrong.status, wrong.headers.get('WWW-Authenticate')]).toEqual([
    401,
    'Bearer error="invalid_token", error_description="The token is invalid or expired."',
  ]);
  expect(await answer.json()).toEqual({ data: ada });
});

test('a session ends with its time', async () => {
  const { app, session } = await newApi();
  const headers = { Authorization: `Bearer ${session.token}` };

  expect((await client(app).get('/v1/me', headers)).status).toBe(200);
  setSystemTime(Date.now() + 60_000);
  expect((await client(app).get('/v1/me', headers)).status).toBe(401);
});

test('by cookie, a request that changes something needs the CSRF token of the session', async () => {
  const { app, session } = await newApi(true);
  const Cookie = `__Host-orbel_session=${session.token}`;
  const statusWith = async (token: string): Promise<number> =>
    (await client(app).post('/v1/me', ada, { Cookie, 'X-CSRF-Token': token })).status;

  expect((await client(app).get('/v1/me', { Cookie })).status).toBe(200);
  expect((await client(app).post('/v1/me', ada, { Cookie })).status).toBe(403);

  const refused = ['0'.repeat(64), 'é', 'é'.repeat(session.csrfToken.length)];

  expect(await Promise.all(refused.map(statusWith))).toEqual([403, 403, 403]);
  expect(await statusWith(session.csrfToken)).toBe(200);
});

test('an API that does not accept the cookie ignores it', async () => {
  const { app, session } = await newApi();

  expect((await client(app).get('/v1/me', { Cookie: `__Host-orbel_session=${session.token}` })).status).toBe(401);
});

test('a store that comes after the sessions is refused, as they would stay in the cache', () => {
  const app = new App(testConfig()).sessionStore(new MemoryStore());

  app.version(1, () => accountRoutes(app.sessions(Account)));

  expect(() => app.sessionStore(new MemoryStore())).toThrow(TypeError);
});
