import { ScalarSchema } from './scalar.ts';
import { firstOf, type Sent } from './schema.ts';

const booleanTexts = new Map([
  ['true', true],
  ['1', true],
  ['false', false],
  ['0', false],
]);

/** True or false. */
export class BooleanSchema extends ScalarSchema<boolean> {
  protected readonly expected = 'must be a boolean';

  protected accepts(value: unknown): value is boolean {
    return typeof value === 'boolean';
  }

  /** `true`, `1`, `false` or `0`; anything else stays as it is, which the check refuses. */
  override read(sent: readonly Sent[]): unknown {
    const value = firstOf(sent);

    return typeof value === 'string' ? (booleanTexts.get(value) ?? value) : value;
  }
}

/** One text of a closed list. */
export class ChoiceSchema<T extends string> extends ScalarSchema<T> {
  readonly #choices: ReadonlySet<unknown>;
  protected readonly expected: string;

  constructor(choices: readonly T[]) {
    super({ json: { type: 'string', enum: choices }, rules: [] });
    this.#choices = new Set(choices);
    this.expected = `must be one of: ${choices.join(', ')}`;
  }

  protected accepts(value: unknown): value is T {
    return this.#choices.has(value);
  }
}

/** True or false. */
export function boolean(): BooleanSchema {
  return new BooleanSchema({ json: { type: 'boolean' }, rules: [] });
}

/** One of the texts: `oneOf('draft', 'published')`. */
export function oneOf<const T extends string>(...choices: readonly [T, ...T[]]): ChoiceSchema<T> {
  return new ChoiceSchema(choices);
}
