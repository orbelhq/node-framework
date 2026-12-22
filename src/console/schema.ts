import type { JsonSchema } from '../validation/index.ts';
import { type Field, fieldTypes, isFieldName } from './fields.ts';
import { boundsOf, checkKeywords, formats } from './keywords.ts';
import { codeOf, lengthOf, numbersNear, numbersOf, samplesOf, textOf, twoOf } from './samples.ts';

/** The code of a schema, the one that stores its value, and two valid values. */
type Shape = Omit<Field, 'name' | 'isRequired'>;

function numberShape(schema: JsonSchema): Shape {
  const kind = schema['type'] === 'integer' ? 'z.int()' : 'z.number()';

  return { input: `${kind}${boundsOf(schema)}`, output: kind, samples: samplesOf(schema, numbersNear(schema)) };
}

function formatShape(schema: JsonSchema): Shape {
  const known = fieldTypes.get(String(formats.get(schema['format'])));

  if (known === undefined) {
    throw new TypeError(`the format ${JSON.stringify(schema['format'])} is not supported`);
  }

  return {
    input: `${known.input}${boundsOf(schema)}`,
    output: known.output,
    samples: samplesOf(
      schema,
      known.samples.map((sample) => sample.slice(1, -1)),
    ),
  };
}

function textShape(schema: JsonSchema): Shape {
  const length = lengthOf(schema);

  return 'format' in schema
    ? formatShape(schema)
    : {
        input: `z.string()${boundsOf(schema)}`,
        output: 'z.string()',
        samples: [textOf('a', length), textOf('b', length)],
      };
}

// One value is enough for an example, unless the list asks for more.
function lengthOfList(schema: JsonSchema): number {
  const length = Math.max(1, ...numbersOf(schema, ['minItems']));

  if (length > 10) {
    throw new TypeError('a list of more than 10 values is too long for an example');
  }

  return length;
}

function listShape(schema: JsonSchema): Shape {
  const element = shapeOf((schema['items'] ?? {}) as JsonSchema);
  const length = lengthOfList(schema);
  const listOf = (sample: string): string => `[${Array(length).fill(sample).join(', ')}]`;

  return {
    input: `z.array(${element.input})${boundsOf(schema)}`,
    output: `z.array(${element.output})`,
    samples: [listOf(element.samples[0]), listOf(element.samples[1])],
  };
}

function isLiteral(value: unknown): value is string | number {
  return typeof value === 'string' || Number.isFinite(value);
}

function enumShape(values: readonly unknown[]): Shape {
  const literals = values.filter((value) => value !== null);

  if (!literals.every(isLiteral)) {
    throw new TypeError('an enum holds texts or numbers');
  }

  const kind = literals.every((value) => typeof value === 'string') ? 'enum' : 'literal';
  const code = `z.${kind}([${literals.map(codeOf).join(', ')}])`;

  const [first, second] = twoOf(literals);

  return { input: code, output: code, samples: [`${first} as const`, `${second} as const`] };
}

function objectCode(parts: readonly string[]): string {
  return `{ ${parts.join(', ')} }`;
}

/** An object of any content. */
const freeShape: Shape = {
  input: 'z.record(z.string(), z.unknown())',
  output: 'z.record(z.string(), z.unknown())',
  samples: ['{ first: 1 }', '{ second: 2 }'],
};

function objectShape(schema: JsonSchema): Shape {
  const fields = propertiesOf(schema);

  if (fields.length === 0) {
    return freeShape;
  }

  return {
    input: `z.object(${objectCode(fields.map(({ name, input }) => `${name}: ${input}`))})`,
    output: `z.object(${objectCode(fields.map(({ name, output }) => `${name}: ${output}`))})`,
    samples: [
      objectCode(fields.map(({ name, samples: [first] }) => `${name}: ${first}`)),
      objectCode(fields.map(({ name, samples: [, second] }) => `${name}: ${second}`)),
    ],
  };
}

const shapes: Readonly<Record<string, (schema: JsonSchema) => Shape>> = {
  string: textShape,
  integer: numberShape,
  number: numberShape,
  boolean: () => ({ input: 'z.boolean()', output: 'z.boolean()', samples: ['true', 'false'] }),
  array: listShape,
  object: objectShape,
};

/** The alternatives of a schema: those of `anyOf`, or one for each of its types. */
function alternativesOf(schema: JsonSchema): readonly JsonSchema[] {
  const { anyOf, type } = schema;

  return Array.isArray(anyOf)
    ? (anyOf as readonly JsonSchema[])
    : [type].flat().map((one) => ({ ...schema, type: one }));
}

function plainShape(schema: JsonSchema): Shape {
  const { type, enum: values } = schema;

  if (Array.isArray(values)) {
    return enumShape(values);
  }

  const write = shapes[String(type)];

  if (write === undefined) {
    throw new TypeError(`the type ${JSON.stringify(type)} is not supported`);
  }

  return write(schema);
}

function allowsNull({ enum: values, nullable }: JsonSchema): boolean {
  return nullable === true || (Array.isArray(values) && values.includes(null));
}

function orNull({ input, output, samples }: Shape): Shape {
  return { input: `${input}.nullable()`, output: `${output}.nullable()`, samples };
}

function onlyOne([schema, ...others]: readonly JsonSchema[]): JsonSchema {
  if (schema === undefined || others.length > 0) {
    throw new TypeError('a value of several types is not supported');
  }

  return schema;
}

function shapeOf(given: JsonSchema): Shape {
  checkKeywords(given);

  const alternatives = alternativesOf(given);
  const schema = onlyOne(alternatives.filter(({ type }) => type !== 'null'));
  const isNullable = alternatives.length > 1 || [given, schema].some(allowsNull);

  checkKeywords(schema);

  return isNullable ? orNull(plainShape(schema)) : plainShape(schema);
}

function namedShape(name: string, schema: JsonSchema): Shape {
  if (!isFieldName(name)) {
    throw new TypeError(`${JSON.stringify(name)} is no name of a field, such as in_stock`);
  }

  try {
    return shapeOf(schema);
  } catch (cause) {
    throw new TypeError(`${name}: ${(cause as Error).message}`, { cause });
  }
}

function fieldOf(name: string, schema: JsonSchema, isRequired: boolean): Field {
  const { input, output, samples } = namedShape(name, schema);
  const rest = isRequired ? '' : '.optional()';

  return { name, input: `${input}${rest}`, output: `${output}${rest}`, samples, isRequired };
}

/** The fields that a JSON Schema describes. Throws on the first one that no code can hold. */
export function propertiesOf(schema: JsonSchema): readonly Field[] {
  checkKeywords(schema);

  const { properties = {}, required = [] } = schema;
  const names = required as readonly string[];

  return Object.entries(properties as Readonly<Record<string, JsonSchema>>).map(([name, schema]) =>
    fieldOf(name, schema, names.includes(name)),
  );
}
