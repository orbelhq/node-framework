import { afterEach, expect, setSystemTime, test } from 'bun:test';

import { createConfig } from '../config/index.ts';
import { Database } from '../database/index.ts';
import { App } from '../http/index.ts';
import type { Router } from '../routing/index.ts';
import { integer, object, string } from '../schema/index.ts';
import { client } from '../testing/index.ts';
import { Sessions } from './sessions.ts';

const Account = object({ account: integer() });

afterEach(() => {
  setSystemTime();
});

function bearing(authorization: string): Request {
  return new Request('http://localhost/', { headers: { Authorization: authorization } });
}

function open(database = new Database(':memory:')): Sessions<{ readonly account: number }> {
  return new Sessions(database, { values: Account, seconds: 60 });
}

function refusal(sessions: Sessions<unknown>, authorization: string): unknown {
  try {
    return sessions.authenticate(bearing(authorization));
  } catch (error) {
    return (error as { status: number }).status;
  }
}

test('a token opens its session, and no other text does', () => {
  const sessions = open();
  const token = sessions.start({ account: 7 });

  expect(token).toMatch(/^[\w-]{43}$/);
  expect(sessions.authenticate(bearing(`bearer ${token}`))).toEqual({ id: 1, values: { account: 7 } });
  expect([`Basic ${token}`, token, `Bearer ${token}x`, 'Bearer', ''].map((sent) => refusal(sessions, sent))).toEqual([
    401, 401, 401, 401, 401,
  ]);
});

test('the database never holds the token', () => {
  const database = new Database(':memory:');
  const token = open(database).start({ account: 7 });

  expect(JSON.stringify(database.table('sessions').find(1))).not.toContain(token);
});

test('a session ends with its time, and the next one removes it', () => {
  const database = new Database(':memory:');
  const sessions = open(database);
  const token = sessions.start({ account: 7 });

  setSystemTime(Date.now() + 60_000);
  expect(refusal(sessions, `Bearer ${token}`)).toBe(401);
  sessions.start({ account: 8 });
  expect(database.table('sessions').count()).toBe(1);
});

test('a session ended or rotated opens no more with its old token', () => {
  const sessions = open();
  const old = sessions.start({ account: 7 });
  const token = sessions.rotate(sessions.authenticate(bearing(`Bearer ${old}`)));
  const session = sessions.authenticate(bearing(`Bearer ${token}`));

  expect([session.values, refusal(sessions, `Bearer ${old}`)]).toEqual([{ account: 7 }, 401]);
  sessions.end(session);
  sessions.end(session);
  expect(refusal(sessions, `Bearer ${token}`)).toBe(401);
});

test('values stored with another schema open no session', () => {
  const database = new Database(':memory:');
  const token = open(database).start({ account: 7 });

  expect(refusal(new Sessions(database, { values: object({ email: string() }) }), `Bearer ${token}`)).toBe(401);
});

test('a session lasts at least a second', () => {
  const create = (): unknown => new Sessions(new Database(':memory:'), { values: Account, seconds: 0 });

  expect(create).toThrow('seconds is a whole number from 1');
});

test('a token opens only the sessions of its own table', () => {
  const database = new Database(':memory:');
  const admins = new Sessions(database, { values: Account, table: 'admin_sessions' });

  expect(refusal(admins, `Bearer ${open(database).start({ account: 7 })}`)).toBe(401);
});

function newApp(sessions: (database: Database) => Sessions<{ readonly account: number }>): App {
  const app = new App(createConfig({ databasePath: ':memory:' }));

  app.version(1, declareMe.bind(undefined, sessions(app.database)));

  return app;
}

function declareMe(sessions: Sessions<{ readonly account: number }>, router: Router): void {
  router.post('/me', { session: sessions, body: Account, returns: Account }, ({ session }) => session.values);
}

test('a protected route answers 401 before it reads its input, and gives the session to its handler', async () => {
  const app = newApp(open);
  const refused = await client(app).post('/v1/me', 'not an object');
  const headers = { Authorization: `Bearer ${open(app.database).start({ account: 7 })}` };

  const wrong = await client(app).post('/v1/me', {}, { Authorization: 'Bearer abc' });

  expect([refused.status, refused.headers.get('WWW-Authenticate')]).toEqual([401, 'Bearer']);
  expect([wrong.status, wrong.headers.get('WWW-Authenticate')]).toEqual([401, 'Bearer error="invalid_token"']);
  expect(await (await client(app).post('/v1/me', { account: 1 }, headers)).json()).toEqual({ data: { account: 7 } });
});
