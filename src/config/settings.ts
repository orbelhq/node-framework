interface Limits {
  readonly min?: number;
  readonly max?: number;
}

/** The settings of the project, such as the address of a service. */
export class Settings {
  readonly #given: Readonly<Record<string, string | undefined>>;

  constructor(given: Readonly<Record<string, string | undefined>>) {
    this.#given = given;
  }

  /** Without it, the project does not start. */
  text(name: string): string {
    const value = Object.hasOwn(this.#given, name) ? this.#given[name] : "";

    if (value === undefined || value === "") {
      throw new WrongSetting(
        `${name} is missing. This project asks for it: give it in an environment variable.`,
      );
    }

    return value;
  }

  /** Written in digits, both limits accepted. */
  integer(name: string, { min, max }: Limits = {}): number {
    const value = this.text(name);
    const number = Number(value);
    const isWritten = Number.isSafeInteger(number) && String(number) === value;

    if (!isWritten || number < (min ?? number) || number > (max ?? number)) {
      throw refusal(name, wholeNumber(min, max));
    }

    return number;
  }

  /** `true` or `false`, and no other word. */
  boolean(name: string): boolean {
    return this.#word(name, ["true", "false"], "true or false") === "true";
  }

  /** The word that chooses, for example, which class answers. */
  oneOf<const Word extends string>(
    name: string,
    words: readonly [Word, ...Word[]],
  ): Word {
    return this.#word(name, words, `one of these words: ${words.join(", ")}`);
  }

  #word<const Word extends string>(
    name: string,
    words: readonly Word[],
    expected: string,
  ): Word {
    const value = this.text(name);
    const word = words.find((known) => known === value);

    if (word === undefined) {
      throw refusal(name, expected);
    }

    return word;
  }
}

export class WrongSetting extends Error {}

/** Without what it received: perhaps a secret is on the wrong line. */
function refusal(name: string, expected: string): WrongSetting {
  return new WrongSetting(`${name} is wrong. Write ${expected}.`);
}

function wholeNumber(min?: number, max?: number): string {
  if (min !== undefined && max !== undefined) {
    return `a whole number, from ${min} to ${max}, in digits`;
  }

  const limits = [
    min === undefined ? [] : `${min} or more`,
    max === undefined ? [] : `${max} or less`,
  ].flat();

  return ["a whole number", ...limits, "in digits"].join(", ");
}
