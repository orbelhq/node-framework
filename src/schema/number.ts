import type { JsonSchema } from './schema.ts';
import { type Rule, ScalarSchema, withRule } from './scalar.ts';

const decimalPattern = /^-?\d+(\.\d+)?$/;

/** A finite number. */
export class NumberSchema extends ScalarSchema<number> {
  protected readonly expected: string = 'must be a number';

  protected accepts(value: unknown): value is number {
    return Number.isFinite(value);
  }

  /** The number written in decimal; any other text stays a text, which the check refuses. */
  override read(texts: readonly string[]): unknown {
    const [text = ''] = texts;

    return decimalPattern.test(text) ? Number(text) : text;
  }

  #with(rule: Rule<number>, json: JsonSchema): this {
    const Same = this.constructor as new (definition: typeof this.definition) => this;

    return new Same(withRule(this.definition, rule, json));
  }

  /** This number or more. */
  min(lowest: number): this {
    const holds = (value: number): boolean => value >= lowest;

    return this.#with({ holds, message: `must be at least ${String(lowest)}` }, { minimum: lowest });
  }

  /** This number or less. */
  max(highest: number): this {
    const holds = (value: number): boolean => value <= highest;

    return this.#with({ holds, message: `must be at most ${String(highest)}` }, { maximum: highest });
  }
}

/** A whole number that JavaScript holds exactly. */
export class IntegerSchema extends NumberSchema {
  protected override readonly expected = 'must be an integer';

  protected override accepts(value: unknown): value is number {
    return Number.isSafeInteger(value);
  }
}

/** A number, such as a price. */
export function number(): NumberSchema {
  return new NumberSchema({ json: { type: 'number' }, rules: [] });
}

/** A whole number, such as an id or a count. */
export function integer(): IntegerSchema {
  return new IntegerSchema({ json: { type: 'integer' }, rules: [] });
}
