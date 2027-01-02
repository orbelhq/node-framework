/** Who asks for an action, and when. */
export interface Caller {
  /** Empty when nobody is signed in, on a public route. */
  readonly id: string;
  readonly now: Temporal.Instant;
  /** The IP address of the machine that calls. */
  readonly address: string;
}
