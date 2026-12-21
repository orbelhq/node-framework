import { type JsonSchema, type Outcome, refuse, refuseType, Schema } from './schema.ts';

/** A condition on a value of the right type, and the end of the sentence that refuses it: "must be ...". */
export interface Rule<T> {
  readonly holds: (value: T) => boolean;
  readonly message: string;
}

/** What makes a scalar schema: its JSON Schema and its rules, checked in order up to the first broken one. */
export interface ScalarDefinition<T> {
  readonly json: JsonSchema;
  readonly rules: readonly Rule<T>[];
}

/** The definition with one more rule, and what it adds to the JSON Schema. */
export function withRule<T>(definition: ScalarDefinition<T>, rule: Rule<T>, json: JsonSchema): ScalarDefinition<T> {
  return { json: { ...definition.json, ...json }, rules: [...definition.rules, rule] };
}

/** The value, or the message of the first rule it breaks. */
export function applyRules<T>(rules: readonly Rule<T>[], value: T): Outcome<T> {
  const broken = rules.find((rule) => !rule.holds(value));

  return broken === undefined ? { value } : refuse(broken.message);
}

/** A value without fields: a text, a number, a boolean or one of a list. */
export abstract class ScalarSchema<T> extends Schema<T> {
  protected readonly definition: ScalarDefinition<T>;
  protected abstract readonly expected: string;

  constructor(definition: ScalarDefinition<T>) {
    super();
    this.definition = definition;
  }

  protected abstract accepts(value: unknown): value is T;

  check(value: unknown): Outcome<T> {
    if (!this.accepts(value)) {
      return refuseType(value, this.expected);
    }

    return applyRules(this.definition.rules, value);
  }

  jsonSchema(): JsonSchema {
    return this.definition.json;
  }
}
