import { expect, test } from 'bun:test';

import { applyRules, ScalarSchema, withRule } from './scalar.ts';
import { refuse } from './schema.ts';

const short = { holds: (text: string) => text.length < 3, message: 'must be short' };
const lower = { holds: (text: string) => text === text.toLowerCase(), message: 'must be in lower case' };

class Code extends ScalarSchema<string> {
  protected readonly expected = 'must be a code';

  protected accepts(value: unknown): value is string {
    return typeof value === 'string';
  }
}

test('the first broken rule refuses the value', () => {
  expect(applyRules([short, lower], 'ab')).toEqual({ value: 'ab' });
  expect(applyRules([short, lower], 'ABC')).toEqual(refuse('must be short'));
});

test('a rule adds to the definition without changing it', () => {
  const definition = { json: { type: 'string' }, rules: [short] };

  expect(withRule(definition, lower, { pattern: 'x' })).toEqual({
    json: { type: 'string', pattern: 'x' },
    rules: [short, lower],
  });
  expect(definition.rules).toEqual([short]);
});

test('a scalar checks its type, then its rules', () => {
  const code = new Code({ json: { type: 'string' }, rules: [lower] });

  expect([code.check('ab'), code.check('AB'), code.check(1), code.check(null)]).toEqual([
    { value: 'ab' },
    refuse('must be in lower case'),
    refuse('must be a code'),
    refuse('must not be null'),
  ]);
  expect([code.jsonSchema(), code.read(['a', 'b']), code.shape('a')]).toEqual([{ type: 'string' }, 'a', 'a']);
});
