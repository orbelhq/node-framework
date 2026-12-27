import type { Field } from './fields.ts';

/** How a column holds a value that the databases do not take as it is: the type that it takes, and its code. */
interface Written {
  readonly type: string;
  readonly codeOf: (value: string) => string;
}

const converted: ReadonlyMap<string, Written> = new Map([
  ['JSON', { type: 'string', codeOf: (value) => `JSON.stringify(${value})` }],
  ['time', { type: 'Date', codeOf: (value) => `new Date(${value})` }],
]);

function typeOf({ type, column, isNullable }: Field): string {
  const written = converted.get(column);

  if (written === undefined) {
    return type;
  }

  const taken = `${written.type}${isNullable ? ' | null' : ''}`;

  return `ColumnType<${type}, ${taken}, ${taken}>`;
}

/** The code that writes a field in its column, and the most lines that Prettier gives it. */
interface Line {
  readonly code: string;
  readonly height: number;
}

function lineOf({ name, column, isNullable }: Field): Line {
  const value = `row.${name}`;
  const code = converted.get(column)?.codeOf(value) ?? value;

  // ESLint takes four conditions in a function: these heights allow no more.
  return isNullable && code !== value
    ? { code: `${name}: ${value} === null ? null : ${code}`, height: 4 }
    : { code: `${name}: ${code}`, height: 1 };
}

// The lines of a function between its braces, without its return.
const tallest = 16;

function heightOf(lines: readonly Line[]): number {
  return lines.reduce((total, { height }) => total + height, 0);
}

/** The lines in groups that a function holds each. */
function groupsOf(lines: readonly Line[]): readonly (readonly Line[])[] {
  return lines.reduce<readonly (readonly Line[])[]>((groups, line) => {
    const last = groups.at(-1) ?? [];

    return heightOf([...last, line]) > tallest ? [...groups, [line]] : [...groups.slice(0, -1), [...last, line]];
  }, []);
}

function functionOf(name: string, model: string, lines: readonly string[]): string {
  const written = lines.map((line) => `    ${line},`).join('\n');

  return `function ${name}(row: Omit<${model}, 'id'>) {\n  return {\n${written}\n  };\n}`;
}

/** The functions that name each column of a table: one, that others share when the fields are many. */
function writersOf(model: string, fields: readonly Field[]): string {
  const [first = [], ...others] = groupsOf(fields.map(lineOf)).map((lines) => lines.map(({ code }) => code));

  if (others.length === 0) {
    return functionOf('columnsOf', model, first);
  }

  const parts = [first, ...others].map((lines, rank) => ({ name: `columnsOfPart${String(rank + 1)}`, lines }));
  const whole = functionOf(
    'columnsOf',
    model,
    parts.map(({ name }) => `...${name}(row)`),
  );

  return [...parts.map(({ name, lines }) => functionOf(name, model, lines)), whole].join('\n\n');
}

/** What the service of a resource says of its table, by the words of its template. */
export function tableWords(model: string, fields: readonly Field[]): Readonly<Record<string, string>> {
  const absent = fields.filter(({ isOptional }) => isOptional).map(({ name }) => `${name}: null`);

  return {
    kysely: fields.some(({ column }) => converted.has(column)) ? 'ColumnType, Generated' : 'Generated',
    types: fields.map((field) => `  readonly ${field.name}: ${typeOf(field)};`).join('\n'),
    absent:
      absent.length > 0
        ? `/** What a new row holds of the fields left out. */\nconst absent = { ${absent.join(', ')} };\n\n`
        : '',
    created: absent.length > 0 ? '{ ...absent, ...params }' : 'params',
    writers: writersOf(model, fields),
  };
}
