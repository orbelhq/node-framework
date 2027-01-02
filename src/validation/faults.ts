import type { Choices } from "../domain/field-type.ts";

const MAX_FAULTS = 100;

type FaultLimits = Readonly<Record<string, number | Choices>>;

/** Why one field is refused. A program reads `code`, a person the sentence. */
export interface Fault {
  readonly field: string;
  readonly code: string;
  readonly message: string;
  readonly limits?: FaultLimits;
}

/** The place of a value in what was sent, such as `lines.0.quantity`. */
export class FieldPath {
  readonly #name: string;
  readonly #faults: Fault[];
  readonly #parent: FieldPath | undefined;
  #isRefused = false;

  private constructor(name: string, faults: Fault[], parent?: FieldPath) {
    this.#name = name;
    this.#faults = faults;
    this.#parent = parent;
  }

  static root(): FieldPath {
    return new FieldPath("", []);
  }

  in(name: string | number): FieldPath {
    const full = this.#name === "" ? String(name) : `${this.#name}.${name}`;

    return new FieldPath(full, this.#faults, this);
  }

  refuse(code: string, message: string, limits?: FaultLimits): void {
    if (this.#faults.length < MAX_FAULTS) {
      const fault = { field: this.#name, code, message };
      this.#faults.push(limits === undefined ? fault : { ...fault, limits });
    }

    this.#mark();
  }

  get isRefused(): boolean {
    return this.#isRefused;
  }

  get faults(): readonly Fault[] {
    return this.#faults;
  }

  #mark(): void {
    this.#isRefused = true;

    if (this.#parent !== undefined) {
      this.#parent.#mark();
    }
  }
}
