import type { DatabaseDriver } from '../database/index.ts';

/** The statements that create the table `idempotency_keys` on a database, for the migration of a project. */
export function keysTable({ columns: { longText } }: DatabaseDriver): string {
  return `
CREATE TABLE idempotency_keys (
  id VARCHAR(64) PRIMARY KEY,
  fingerprint VARCHAR(64) NOT NULL,
  owner VARCHAR(32) NOT NULL,
  response ${longText} NOT NULL,
  expires_at BIGINT NOT NULL
);

CREATE INDEX idempotency_keys_expires_at ON idempotency_keys (expires_at);
`;
}
