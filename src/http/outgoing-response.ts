/** What a caller receives. */
export interface OutgoingResponse {
  readonly status: number;
  readonly content: string;
  readonly headers: ReadonlyMap<string, string>;
  /** Why it is an error. Only the logs say the reason. */
  readonly error?: { readonly code: string; readonly reason: string };
}
