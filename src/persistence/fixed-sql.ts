/** Only a text that is written in the code: a value never becomes SQL (P4). */
export type FixedSql<Sql extends string> = Sql extends unknown
  ? Record<never, never> extends Record<Sql, unknown>
    ? never
    : Sql
  : never;
