import { type Issue, type JsonSchema, type Outcome, refuseType, Schema, type Sent } from './schema.ts';
import { applyRules, type Rule, type ScalarDefinition, withRule } from './scalar.ts';
import { valueOf, within } from './outcome.ts';

/** A list of values of one schema. */
export class ArraySchema<T> extends Schema<readonly T[]> {
  readonly #element: Schema<T>;
  readonly #definition: ScalarDefinition<readonly unknown[]>;

  constructor(element: Schema<T>, definition: ScalarDefinition<readonly unknown[]>) {
    super();
    this.#element = element;
    this.#definition = definition;
  }

  check(value: unknown): Outcome<readonly T[]> {
    if (!Array.isArray(value)) {
      return refuseType(value, 'must be an array');
    }

    const elements: readonly unknown[] = value;
    const counted = applyRules(this.#definition.rules, elements);

    return 'issues' in counted ? counted : this.#checkElements(elements);
  }

  #checkElements(elements: readonly unknown[]): Outcome<readonly T[]> {
    const outcomes = elements.map((element) => this.#element.check(element));
    const issues: readonly Issue[] = outcomes.flatMap((outcome, index) => within(String(index), outcome));

    return issues.length > 0 ? { issues } : { value: outcomes.flatMap(valueOf) };
  }

  jsonSchema(): JsonSchema {
    return { ...this.#definition.json, items: this.#element.jsonSchema() };
  }

  /** Every value of a repeated key: `?tag=a&tag=b`. */
  override read(sent: readonly Sent[]): unknown {
    return sent.map((value) => this.#element.read([value]));
  }

  override shape(value: readonly T[]): unknown {
    return value.map((element) => this.#element.shape(element));
  }

  #with(rule: Rule<readonly unknown[]>, json: JsonSchema): ArraySchema<T> {
    return new ArraySchema(this.#element, withRule(this.#definition, rule, json));
  }

  /** At least this many values. */
  min(count: number): ArraySchema<T> {
    const holds = (values: readonly unknown[]): boolean => values.length >= count;

    return this.#with({ holds, message: `must have at least ${String(count)} values` }, { minItems: count });
  }

  /** At most this many values. */
  max(count: number): ArraySchema<T> {
    const holds = (values: readonly unknown[]): boolean => values.length <= count;

    return this.#with({ holds, message: `must have at most ${String(count)} values` }, { maxItems: count });
  }
}

/** A list of values of the schema: `array(string().max(20)).max(5)`. */
export function array<T>(element: Schema<T>): ArraySchema<T> {
  return new ArraySchema(element, { json: { type: 'array' }, rules: [] });
}
