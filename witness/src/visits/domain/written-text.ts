import type { Invalid } from "@orbelhq/node-framework/domain";

export interface WrittenText {
  readonly value: string;
}

export function checkWriting(
  { value }: WrittenText,
  writing: RegExp,
  Refusal: new () => Invalid,
): void {
  if (!writing.test(value)) {
    throw new Refusal();
  }
}
