/** What the statements of a transaction see of the others (T14). */
export type Isolation =
  /** What is stored when each statement starts. */
  | "read committed"
  /** As if the actions were done one after the other. */
  | "serializable"
  /** The same moment for every statement of a read. */
  | "repeatable read";
