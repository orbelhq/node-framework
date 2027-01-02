import { BlockList, isIP, isIPv4 } from "node:net";

const MAPPED = "::ffff:";
const RANGE = /^([^/]+)(?:\/(\d{1,3}))?$/;

/** The address of who calls, behind the proxies of the project (O13). */
export class Proxies {
  readonly #trusted = new BlockList();

  /** @param addresses each one, such as 192.0.2.1, or a range, such as 10.0.0.0/8 */
  constructor(addresses: readonly string[]) {
    for (const address of addresses) {
      this.#trust(address);
    }
  }

  /**
   * Each proxy adds at the end the address that called it: the caller is the
   * last one that is not a proxy.
   */
  addressOf(connected: string, forwarded: string): string {
    let address = withoutMapping(connected);

    for (const before of forwarded.split(",").toReversed()) {
      const next = withoutMapping(before.trim());

      if (!this.trusts(address) || isIP(next) === 0) {
        break;
      }

      address = next;
    }

    return address;
  }

  trusts(address: string): boolean {
    const plain = withoutMapping(address);

    return isIP(plain) !== 0 && this.#trusted.check(plain, familyOf(plain));
  }

  #trust(written: string): void {
    const [, address = "", bits] = RANGE.exec(written) ?? [];
    const longest = isIPv4(address) ? 32 : 128;
    const prefix = Number(bits ?? longest);

    if (isIP(address) === 0 || prefix > longest) {
      throw new WrongProxy();
    }

    this.#trusted.addSubnet(address, prefix, familyOf(address));
  }
}

/** It does not quote the setting: a secret can be on the wrong line. */
class WrongProxy extends RangeError {
  constructor() {
    super(
      "TRUSTED_PROXIES is wrong. Write addresses such as 10.0.0.0/8 with commas between them, or none.",
    );
  }
}

function familyOf(address: string): "ipv4" | "ipv6" {
  return isIPv4(address) ? "ipv4" : "ipv6";
}

/** A server that listens to both versions sees `::ffff:192.0.2.1`. */
function withoutMapping(address: string): string {
  const mapped = address.startsWith(MAPPED)
    ? address.slice(MAPPED.length)
    : address;

  return isIPv4(mapped) ? mapped : address;
}
