import querystring from "node:querystring";
import type { Engine } from "./engine.ts";
import { MySql } from "./mysql.ts";
import { PostgreSql } from "./postgresql.ts";
import { Sqlite } from "./sqlite.ts";

const SAME_MACHINE: readonly string[] = ["127.0.0.1", "localhost", "::1"];
const USUAL_PORTS = { mysql: 3_306, postgresql: 5_432 } as const;
const FORMS = [
  "sqlite:data/app.db, mysql://user:password@host/name",
  "postgresql://user:password@host/name",
].join(" or ");
const SQLITE = /^sqlite:(?:\/\/)?/;

/** Where a server of databases answers, and for whom. */
export interface Address {
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly user: string;
  readonly password: string;
  /** The same machine, or a network that the project trusts (D12). */
  readonly isPrivate: boolean;
}

/** The sentence never quotes the address, which holds a password (P2). */
class WrongAddress extends Error {
  constructor(setting: string) {
    super(`${setting} is written as ${FORMS} (P2).`);
  }
}

/** @param privateHosts each `machine:port` that is reached without encryption */
export function engineAt(
  setting: string,
  url: string,
  privateHosts: readonly string[],
): Engine {
  if (SQLITE.test(url)) {
    return new Sqlite(url.replace(SQLITE, ""));
  }

  const parts = URL.parse(url);
  const address = parts && addressIn(parts, privateHosts);

  if (!address) {
    throw new WrongAddress(setting);
  }

  return parts.protocol === "mysql:"
    ? new MySql(address)
    : new PostgreSql(address);
}

function addressIn(
  { protocol, hostname, port, pathname, username, password }: URL,
  privateHosts: readonly string[],
): Address | undefined {
  const scheme = protocol.slice(0, -1);
  const host = hostname.replaceAll(/^\[|\]$/g, "");
  const database = pathname.slice(1);

  if (!isServer(scheme) || !host || !database || !username) {
    return;
  }

  const usedPort = port === "" ? USUAL_PORTS[scheme] : Number(port);

  return {
    host,
    port: usedPort,
    // It accepts a password that holds a percent sign alone.
    database: querystring.unescape(database),
    user: querystring.unescape(username),
    password: querystring.unescape(password),
    isPrivate:
      SAME_MACHINE.includes(host) ||
      privateHosts.includes(`${host}:${usedPort}`),
  };
}

function isServer(scheme: string): scheme is keyof typeof USUAL_PORTS {
  return Object.hasOwn(USUAL_PORTS, scheme);
}
