/** The caller receives 404: a project does not write its own "order not found". */
export class NotFound extends Error {
  readonly code: string;

  /** @param thing empty when nothing names it */
  constructor(thing: string) {
    super(`This ${thing.replaceAll("_", " ") || "thing"} does not exist.`);
    this.code = thing === "" ? "not_found" : `${thing}_not_found`;
  }
}
