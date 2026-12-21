import { BlockList, isIP } from 'node:net';

function family(address: string): 'ipv4' | 'ipv6' {
  return isIP(address) === 6 ? 'ipv6' : 'ipv4';
}

// The prefix of a network of one address.
const widest = { ipv4: '32', ipv6: '128' };

function addNetwork(networks: BlockList, network: string): void {
  const address = network.replace(/\/.*$/, '');
  const prefix = network.includes('/') ? network.slice(address.length + 1) : widest[family(address)];

  try {
    networks.addSubnet(address, Number.parseInt(prefix, 10), family(address));
  } catch (cause) {
    throw new TypeError(`TRUSTED_PROXIES must list IP addresses or networks, not ${JSON.stringify(network)}.`, {
      cause,
    });
  }
}

// A server that listens on IPv6 too sees an IPv4 client as ::ffff:192.0.2.1.
function unmap(address: string): string {
  return address.replace(/^::ffff:(?=\d+\.)/i, '');
}

/** The proxies in front of the API, the only ones whose `X-Forwarded-For` is believed. */
export class TrustedProxies {
  readonly #networks = new BlockList();

  /** Reads addresses and networks, such as `10.0.0.0/8`. */
  constructor(networks: readonly string[]) {
    for (const network of networks) {
      addNetwork(this.#networks, network);
    }
  }

  /** The address of the client: the last one of `X-Forwarded-For` that is no trusted proxy, or the connection's. */
  clientAddress(peer: string, forwardedFor: string | null): string {
    const forwarded = (forwardedFor ?? '').split(',').map((address) => address.trim());
    const hops = [...forwarded, peer].map(unmap);
    const client = hops.findLastIndex((address) => !this.#trusts(address));

    return this.#lastAddress(hops, client);
  }

  // A hop that is no address was forged or cut: the proxy that reported it is the closest one known.
  #lastAddress(hops: readonly string[], client: number): string {
    const known = hops.slice(Math.max(client, 0)).find((address) => isIP(address) !== 0);

    return known ?? '';
  }

  #trusts(address: string): boolean {
    return isIP(address) !== 0 && this.#networks.check(address, family(address));
  }
}
