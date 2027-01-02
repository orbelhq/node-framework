/** The database itself ends a statement after them (P5). */
export const STATEMENT_SECONDS = 10;
/** So that it ends the statement before the core stops listening. */
export const ANSWER_SECONDS = STATEMENT_SECONDS + 2;
export const CONNECT_SECONDS = 2;
