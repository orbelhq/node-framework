import { getCACertificates } from "node:tls";

/** Those of Node.js, and those that this machine trusts (D12). */
export function certificateAuthorities(): string[] {
  return [...getCACertificates("default"), ...getCACertificates("system")];
}
