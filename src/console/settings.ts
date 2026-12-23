import { isDeepStrictEqual } from 'node:util';

type Fields = Readonly<Record<string, unknown>>;

const strictOptions = [
  'strict',
  'exactOptionalPropertyTypes',
  'noUncheckedIndexedAccess',
  'noImplicitOverride',
  'noImplicitReturns',
  'noFallthroughCasesInSwitch',
  'noPropertyAccessFromIndexSignature',
  'noUnusedLocals',
  'noUnusedParameters',
  'erasableSyntaxOnly',
  'verbatimModuleSyntax',
  'isolatedModules',
  'forceConsistentCasingInFileNames',
];
const looseOptions = ['allowUnreachableCode', 'allowUnusedLabels', 'skipLibCheck'];
const checkedFolders = ['src', 'bootstrap', 'database', 'tests', '*.ts'];
const prettierSettings = { printWidth: 120, singleQuote: true };

function wrongOptions(options: Fields, names: readonly string[], expected: boolean): readonly string[] {
  return names
    .filter((name) => options[name] !== expected)
    .map((name) => `tsconfig.json: "${name}" is ${String(expected)}`);
}

function looseCompiler({ compilerOptions, include, ...others }: Fields): readonly string[] {
  const options = (compilerOptions ?? {}) as Fields;

  return [
    ...wrongOptions(options, strictOptions, true),
    ...wrongOptions(options, looseOptions, false),
    ...(isDeepStrictEqual(include, checkedFolders)
      ? []
      : [`tsconfig.json: "include" is ${JSON.stringify(checkedFolders)}`]),
    ...Object.keys(others).map((name) => `tsconfig.json: "${name}" is left out`),
  ];
}

function loosePrettier(settings: unknown, manifest: Fields): readonly string[] {
  return [
    ...(isDeepStrictEqual(settings, prettierSettings)
      ? []
      : [`.prettierrc.json: it is ${JSON.stringify(prettierSettings)}`]),
    ...('prettier' in manifest ? ['package.json: "prettier" is left out, for .prettierrc.json'] : []),
  ];
}

/** The settings of TypeScript and Prettier that check less than those of the framework, with what each one is. */
export function looseSettings(read: (path: string) => string): readonly string[] {
  const parse = (path: string): unknown => JSON.parse(read(path));

  return [
    ...looseCompiler(parse('tsconfig.json') as Fields),
    ...loosePrettier(parse('.prettierrc.json'), parse('package.json') as Fields),
  ];
}
