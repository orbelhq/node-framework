import assert from "node:assert/strict";
import { test } from "node:test";
import { parseEnv } from "node:util";
import { logSettings, serverSettings } from "../../src/config/core-settings.ts";

const GIVEN = `
DATABASE_URL=postgresql://shop:secret@db/shop
TRUSTED_PROXIES="10.0.0.0/8, 192.0.2.1"
`;

test("logs say the program and its version", () => {
  const given = parseEnv(`
    SERVICE_NAME=shop
    SERVICE_VERSION=1.4.0
    ENVIRONMENT=staging
    LOG_LEVEL=debug
    LOG_HIDDEN_FIELDS=badge
  `);

  assert.deepEqual(logSettings(given), {
    service: { name: "shop", version: "1.4.0", environment: "staging" },
    level: "debug",
    hiddenFields: "badge",
  });
});

test("an empty setting is the same as a missing one", () => {
  const usual = {
    service: { name: "app", version: "dev", environment: "production" },
    level: "info",
    hiddenFields: "",
  };

  assert.deepEqual(logSettings({}), usual);
  assert.deepEqual(logSettings(parseEnv("SERVICE_NAME=\nLOG_LEVEL=")), usual);
});

test("a server knows its port, its database and its proxies", () => {
  assert.deepEqual(serverSettings(parseEnv(`${GIVEN}PORT=65535`)), {
    isLocal: false,
    port: 65_535,
    databaseUrl: "postgresql://shop:secret@db/shop",
    trustedProxies: ["10.0.0.0/8", "192.0.2.1"],
  });
  assert.equal(serverSettings(parseEnv(GIVEN)).port, 8_000);
});

test("no proxy is trusted when the setting says none", () => {
  const given = parseEnv(`${GIVEN}TRUSTED_PROXIES=none`);

  assert.deepEqual(serverSettings(given).trustedProxies, []);
});

test("a local server needs no proxy", () => {
  const given = parseEnv("ENVIRONMENT=local\nDATABASE_URL=sqlite:data/app.db");
  const settings = serverSettings(given);

  assert.equal(settings.isLocal, true);
  assert.deepEqual(settings.trustedProxies, []);
});

const WRONG_PORT = /^PORT is a number from 1 to 65535\.$/;
const REFUSED: Readonly<Record<string, readonly [string, RegExp]>> = {
  "a port above the last one": ["PORT=65536", WRONG_PORT],
  "the port 0": ["PORT=0", WRONG_PORT],
  "a port that is not written as one": ["PORT=8e3", WRONG_PORT],
  "a port that is a word": ["PORT=http", WRONG_PORT],
  "no database": ["DATABASE_URL=", /^DATABASE_URL is missing/],
  "a database that is not known": [
    "DATABASE_URL=oracle://shop:secret@db",
    /^(?!.*secret).*sqlite:, mysql: or postgresql:/,
  ],
  "a server that says nothing of its proxies": [
    "TRUSTED_PROXIES=",
    /^TRUSTED_PROXIES is missing/,
  ],
};

for (const [name, [wrong, message]] of Object.entries(REFUSED)) {
  test(`refuses ${name}`, () => {
    const given = parseEnv(GIVEN + wrong);

    assert.throws(() => serverSettings(given), { message });
  });
}
