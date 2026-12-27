/** The names that the code of a resource gives it, from the name of its model: `ProductLine`. */
export interface Names {
  /** The type of one: `ProductLine`. */
  readonly model: string;
  /** The type of several: `ProductLines`. */
  readonly models: string;
  /** The variable that holds its controller: `productLines`. */
  readonly variable: string;
  /** The file of the model: `product-line`. */
  readonly file: string;
  /** Its folder, and its path in a URL: `product-lines`. */
  readonly path: string;
  /** Its table: `product_lines`. */
  readonly table: string;
  /** One, in a sentence: `a product line`. */
  readonly one: string;
  /** Several, in a sentence: `product lines`. */
  readonly many: string;
}

// ESLint refuses these words in a name, whatever the project.
const vague = /(^|-)(data|items?|temp|tmp|helpers?|managers?|utils?|foo|bar|baz)(-|$)/;

// The names that the code of a resource, or one of its files, already holds.
const taken = [
  'Check',
  'ColumnType',
  'Context',
  'Controller',
  'Created',
  'Database',
  'Date',
  'Generated',
  'Omit',
  'Page',
  'PageRequest',
  'Param',
  'Precondition',
  'Promise',
  'Response',
  'Route',
  'Service',
  'Storage',
  'Table',
];

const plurals: readonly (readonly [ending: RegExp, plural: string])[] = [
  [/([^aeiou])y$/, '$1ies'],
  [/(s|x|z|ch|sh)$/, '$1es'],
  [/$/, 's'],
];

function pluralOf(word: string): string {
  const [ending, plural] = plurals.find(([pattern]) => pattern.test(word)) ?? [/$/, 's'];

  return word.replace(ending, plural);
}

function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function isUsable(model: string, file: string): boolean {
  return !taken.includes(model) && !vague.test(file);
}

// The name of the file of a model: a longer one would push the generated code past the limits of the project.
const longest = 24;

function isWritten(model: string, file: string): boolean {
  return file.length <= longest && /^([A-Z][a-z\d]+)+$/.test(model);
}

function check(model: string, file: string): void {
  if (!isWritten(model, file)) {
    const rule = `write it as Product or ProductLine, in ${String(longest)} characters at most as product-line`;

    throw new TypeError(`${JSON.stringify(model)} is no name of a model: ${rule}.`);
  }

  if (!isUsable(model, file)) {
    throw new TypeError(`The name ${model} is taken by the framework, or too vague: say what it is in your domain.`);
  }
}

/** The names of a resource. Throws when the model has a name that the code could not carry. */
export function namesOf(model: string): Names {
  const words = model.split(/(?=[A-Z])/).map((word) => word.toLowerCase());

  check(model, words.join('-'));

  const several = [...words.slice(0, -1), pluralOf(words.at(-1) ?? '')];
  const models = several.map(capitalize).join('');

  return {
    model,
    models,
    variable: models.charAt(0).toLowerCase() + models.slice(1),
    file: words.join('-'),
    path: several.join('-'),
    table: several.join('_'),
    one: `${/^[aeio]/.test(model.toLowerCase()) ? 'an' : 'a'} ${words.join(' ')}`,
    many: several.join(' '),
  };
}

const singulars: readonly (readonly [ending: RegExp, singular: string])[] = [
  [/ies$/, 'y'],
  [/es$/, ''],
  [/s$/, ''],
];

/** The model of a path: `ProductLine` for `product-lines`. Throws when the path is not the plural of a word. */
export function modelAt(path: string): string {
  const file = singulars
    .map(([ending, singular]) => path.replace(ending, singular))
    .find((word) => word !== path && pluralOf(word) === path);

  if (file === undefined) {
    throw new TypeError(`${path} is not the plural of a model, such as product-lines`);
  }

  return file.split('-').map(capitalize).join('');
}
