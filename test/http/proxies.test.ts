import assert from "node:assert/strict";
import { test } from "node:test";
import { Proxies } from "../../src/http/proxies.ts";

const proxies = new Proxies(["10.0.0.0/8", "192.0.2.1", "2001:db8::/32"]);

const WRONG = /^TRUSTED_PROXIES is wrong\. Write addresses such as /;

const CALLERS: Readonly<Record<string, readonly [string, string, string]>> = {
  "who connects, without a proxy": ["203.0.113.7", "", "203.0.113.7"],
  "who connects, when this is not a proxy": [
    "203.0.113.7",
    "198.51.100.1",
    "203.0.113.7",
  ],
  "who called the proxy": ["10.1.2.3", "203.0.113.7", "203.0.113.7"],
  "who called the first of two proxies": [
    "10.1.2.3",
    "203.0.113.7, 192.0.2.1",
    "203.0.113.7",
  ],
  "the last one that no proxy of ours wrote": [
    "10.1.2.3",
    "127.0.0.1, 203.0.113.7",
    "203.0.113.7",
  ],
  "the proxy, when it says nothing that is an address": [
    "10.1.2.3",
    "unknown",
    "10.1.2.3",
  ],
  "an address in version 4 that came as a version 6": [
    "::ffff:10.1.2.3",
    "::ffff:203.0.113.7",
    "203.0.113.7",
  ],
  "who called a proxy in version 6": [
    "2001:db8::1",
    "2001:db9::7",
    "2001:db9::7",
  ],
};

for (const [name, [connected, forwarded, caller]] of Object.entries(CALLERS)) {
  test(`the caller is ${name}`, () => {
    assert.equal(proxies.addressOf(connected, forwarded), caller);
  });
}

test("a caller who left has no address, and is not a proxy", () => {
  assert.equal(proxies.trusts(""), false);
});

for (const address of ["nginx", "10.0.0.0/33", "10.0.0.0/", "::1/129", ""]) {
  test(`refuses "${address}" as a proxy`, () => {
    assert.throws(() => new Proxies([address]), {
      message: WRONG,
    });
  });
}
