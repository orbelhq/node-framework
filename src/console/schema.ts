import type { JsonSchema } from '../validation/index.ts';
import { type Field, fieldTypes, isFieldName } from './fields.ts';
import { boundsOf, checkKeywords, formats } from './keywords.ts';
import { codeOf, lengthOf, numbersNear, numbersOf, samplesOf, textOf, twoOf } from './samples.ts';

/** The code of a schema, the one that shows its value, the type of this value, its column, and two valid values. */
type Shape = Omit<Field, 'name' | 'isNullable' | 'isOptional'>;

/** A property of an object, by its name. */
interface Property {
  readonly name: string;
  readonly shape: Shape;
  readonly isOptional: boolean;
}

function numberShape(schema: JsonSchema): Shape {
  const [kind, column] = schema['type'] === 'integer' ? ['z.int()', 'BIGINT'] : ['z.number()', 'DOUBLE PRECISION'];
  const samples = samplesOf(schema, numbersNear(schema));

  return { input: `${kind}${boundsOf(schema)}`, output: kind, type: 'number', samples, column };
}

function formatShape(schema: JsonSchema): Shape {
  const known = fieldTypes.get(String(formats.get(schema['format'])));

  if (known === undefined) {
    throw new TypeError(`the format ${JSON.stringify(schema['format'])} is not supported`);
  }

  return {
    input: `${known.input}${boundsOf(schema)}`,
    output: known.output,
    type: known.type,
    samples: samplesOf(
      schema,
      known.samples.map((sample) => sample.slice(1, -1)),
    ),
    column: known.column,
  };
}

function textShape(schema: JsonSchema): Shape {
  if ('format' in schema) {
    return formatShape(schema);
  }

  const length = lengthOf(schema);
  const [most = Infinity] = numbersOf(schema, ['maxLength']);

  return {
    input: `z.string()${boundsOf(schema)}`,
    output: 'z.string()',
    type: 'string',
    samples: [textOf('a', length), textOf('b', length)],
    // MySQL indexes a text of a known length only.
    column: most <= 255 ? 'VARCHAR(255)' : 'TEXT',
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
    type: `(${element.type})[]`,
    samples: [listOf(element.samples[0]), listOf(element.samples[1])],
    column: 'JSON',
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

  const hasNumbers = literals.some((value) => typeof value === 'number');
  const code = `z.${hasNumbers ? 'literal' : 'enum'}([${literals.map(codeOf).join(', ')}])`;
  const [first, second] = twoOf(literals);

  return {
    input: code,
    output: code,
    type: literals.map(codeOf).join(' | '),
    samples: [`${first} as const`, `${second} as const`],
    column: hasNumbers ? 'DOUBLE PRECISION' : 'VARCHAR(255)',
  };
}

function objectCode(parts: readonly string[]): string {
  return `{ ${parts.join(', ')} }`;
}

/** An object of any content. */
const freeShape: Shape = {
  input: 'z.record(z.string(), z.unknown())',
  output: 'z.record(z.string(), z.unknown())',
  type: 'Record<string, unknown>',
  samples: ['{ first: 1 }', '{ second: 2 }'],
  column: 'JSON',
};

/** The code of the properties of an object that a column holds whole: one that is absent stays absent. */
function schemasOf(properties: readonly Property[]): Pick<Shape, 'input' | 'output' | 'type'> {
  const schemaWith = (kind: 'input' | 'output'): string =>
    objectCode(
      properties.map(({ name, shape, isOptional }) => `${name}: ${shape[kind]}${isOptional ? '.optional()' : ''}`),
    );
  const types = properties.map(({ name, shape: { type }, isOptional }) =>
    isOptional ? `${name}?: ${type} | undefined` : `${name}: ${type}`,
  );

  return {
    input: `z.object(${schemaWith('input')})`,
    output: `z.object(${schemaWith('output')})`,
    type: `{ ${types.join('; ')} }`,
  };
}

function objectShape(schema: JsonSchema): Shape {
  const properties = propertiesOf(schema);

  if (properties.length === 0) {
    return freeShape;
  }

  const codeWith = (codeIn: (shape: Shape) => string): string =>
    objectCode(properties.map(({ name, shape }) => `${name}: ${codeIn(shape)}`));

  return {
    ...schemasOf(properties),
    samples: [codeWith(({ samples: [first] }) => first), codeWith(({ samples: [, second] }) => second)],
    column: 'JSON',
  };
}

const shapes: Readonly<Record<string, (schema: JsonSchema) => Shape>> = {
  string: textShape,
  integer: numberShape,
  number: numberShape,
  boolean: () => ({
    input: 'z.boolean()',
    output: 'z.boolean()',
    type: 'boolean',
    samples: ['true', 'false'],
    column: 'BOOLEAN',
  }),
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

function orNull(shape: Shape): Shape {
  return {
    ...shape,
    input: `${shape.input}.nullable()`,
    output: `${shape.output}.nullable()`,
    type: `${shape.type} | null`,
  };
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

function propertiesOf(schema: JsonSchema): readonly Property[] {
  checkKeywords(schema);

  const { properties = {}, required = [] } = schema;
  const names = required as readonly string[];

  return Object.entries(properties as Readonly<Record<string, JsonSchema>>).map(([name, schema]) => ({
    name,
    shape: namedShape(name, schema),
    isOptional: !names.includes(name),
  }));
}

// A column has no absent value: it holds `NULL`, and the resource shows `null`.
function fieldOf({ name, shape, isOptional }: Property): Field {
  const isNull = shape.output.endsWith('.nullable()');
  const { output, type } = isOptional && !isNull ? orNull(shape) : shape;
  const input = `${shape.input}${isOptional ? '.exactOptional()' : ''}`;

  return { ...shape, name, input, output, type, isNullable: isOptional || isNull, isOptional };
}

/** The fields that a JSON Schema describes. Throws on the first one that no code can hold. */
export function fieldsOf(schema: JsonSchema): readonly Field[] {
  return propertiesOf(schema).map(fieldOf);
}
