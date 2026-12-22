import { expect, test } from 'bun:test';
import { z } from 'zod';

import { check, checkInput, messageOf, messagesByField } from '../../src/validation/check.ts';

const User = z.object({ name: z.string().min(1), address: z.object({ city: z.string() }) });

test('a valid value keeps its declared fields only', () => {
  const ada = { name: 'Ada', address: { city: 'London' } };

  expect(check(User, { ...ada, admin: true }).data).toEqual(ada);
});

test('every wrong field is named at once, with its sentences', () => {
  const refused = z.string().min(3).regex(/^a/);
  const { error = new z.ZodError([]) } = check(User.extend({ code: refused }), { address: {}, code: 'b' });

  expect(messagesByField(error)).toEqual({
    name: ['The name field is required.'],
    'address.city': ['The address.city field is required.'],
    code: ['The code field must be at least 3 characters.', 'The code field does not have the expected format.'],
  });
  expect(messageOf(error)).toStartWith('The name field is required. The address.city field is required. The code');
});

test('a rule that waits checks the input of a request', async () => {
  const email = z.email().refine((address) => Promise.resolve(address !== 'ada@example.com'), 'This email is taken.');
  const { error } = await checkInput(z.object({ email }), { email: 'ada@example.com' });

  expect(error?.issues.map(({ message }) => message)).toEqual(['This email is taken.']);
});
