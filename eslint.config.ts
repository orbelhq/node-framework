// The limits of AGENTS.md. `bun run lint` fails on any issue and tests/eslint-config.test.ts pins every value below:
// loosening one fails the tests.
import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

const vagueWords = ['data', 'items?', 'temp', 'tmp', 'helpers?', 'managers?', 'utils?', 'foo', 'bar', 'baz'];
const lowerWords = vagueWords.join('|');
const upperWords = lowerWords.toUpperCase();
const titleWords = vagueWords.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('|');
// A vague word is a whole name or a word of one: `data`, `$data`, `userData`, `DataSource`, `RAW_DATA`, `rawDATA`;
// not `database` nor `TEMPLATE`.
const vagueName = `(^|[_$])(${lowerWords})(?![a-z])|(${titleWords})(?![a-z])|(?<![A-Z])(${upperWords})(?![A-Z])`;

// The names a declaration binds. Object keys and type members are left out: they spell the wire contract.
const boundNames = [
  'VariableDeclarator > Identifier.id',
  'ObjectPattern > Property > Identifier.value',
  'ArrayPattern > Identifier',
  'RestElement > Identifier.argument',
  'AssignmentPattern > Identifier.left',
  ':function > Identifier.id',
  ':function > Identifier.params',
  ':matches(TSDeclareFunction, TSEmptyBodyFunctionExpression) > Identifier.params',
  'TSDeclareFunction > Identifier.id',
  'CatchClause > Identifier.param',
  'ClassDeclaration > Identifier.id',
  'ClassExpression > Identifier.id',
  ':matches(PropertyDefinition, MethodDefinition, AccessorProperty) > :matches(Identifier, PrivateIdentifier).key',
  'TSInterfaceDeclaration > Identifier.id',
  'TSTypeAliasDeclaration > Identifier.id',
  'TSTypeParameter > Identifier.name',
  'ImportSpecifier > Identifier.local',
  'ImportDefaultSpecifier > Identifier.local',
  'ImportNamespaceSpecifier > Identifier.local',
];

// An `else if` continues its `if`: it does not nest.
const blockTypes = [
  'IfStatement:not(IfStatement > .alternate)',
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
  'SwitchStatement',
  'TryStatement',
];
const closureTypes = ['ArrowFunctionExpression', 'FunctionExpression'];
const blocks = `:matches(${blockTypes.join(', ')})`;
const closures = `:matches(${closureTypes.join(', ')})`;
const blocksOrClosures = `:matches(${[...blockTypes, ...closureTypes].join(', ')})`;

const strictSyntax = [
  {
    selector: `:matches(${boundNames.join(', ')})[name=/${vagueName}/]`,
    message: 'Vague name: say the role (AGENTS.md, Limits).',
  },
  {
    selector: "MethodDefinition[kind='constructor'] > FunctionExpression[params.length>2]",
    message: 'A constructor takes at most 2 parameters (AGENTS.md, Limits).',
  },
  {
    selector: ':matches(ImportExpression, TSImportType)',
    message: 'Import statically, at the top of the file: the imports show what a module depends on.',
  },
  {
    selector: `:function ${closures} ${blocksOrClosures}`,
    message: 'Nesting deeper than 1: a function literal counts as a block (AGENTS.md, Limits).',
  },
  {
    selector: `:function ${blocks} ${closures}`,
    message: 'Nesting deeper than 1: a function literal counts as a block (AGENTS.md, Limits).',
  },
];

const skippedTests = ['describe', 'it', 'test'].flatMap((object) =>
  ['only', 'skip', 'skipIf', 'todo', 'todoIf', 'if', 'failing'].map((property) => ({
    object,
    property,
    message: 'Every test runs and passes: no only, skip, todo or failing (AGENTS.md, Never).',
  })),
);

const runtimeMessage = 'The code runs on Node.js: use node: modules.';
const runtimeImports = [{ name: 'bun', message: runtimeMessage }];

const facadeMessage = 'Another module is reached through its façade, <module>/index.ts (AGENTS.md, Architecture).';
const runtimeModules = { group: ['bun:*', '!bun:test'], message: runtimeMessage };
const moduleImports = [runtimeModules, { group: ['../*/*', '!../*/index.ts', '../../*'], message: facadeMessage }];
const enterModule = { group: ['./*/**', '!./*/index.ts'], message: facadeMessage };

export default defineConfig(
  {
    linterOptions: {
      noInlineConfig: true,
      reportUnusedDisableDirectives: 'error',
      reportUnusedInlineConfigs: 'error',
    },
  },
  js.configs.recommended,
  // TypeScript checks the JavaScript too, so it has the rules of every other file.
  { ...tseslint.configs.eslintRecommended, files: ['**/*.js'] },
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      complexity: ['error', { max: 3 }],
      'max-statements': ['error', { max: 8 }],
      'max-lines-per-function': ['error', { max: 20, skipBlankLines: false, skipComments: false, IIFEs: true }],
      'max-depth': ['error', { max: 1 }],
      'max-lines': ['error', { max: 300, skipBlankLines: false, skipComments: false }],
      'max-len': ['error', { code: 120 }],
      '@typescript-eslint/max-params': ['error', { max: 4 }],
      '@typescript-eslint/ban-ts-comment': [
        'error',
        { 'ts-check': false, 'ts-expect-error': true, 'ts-ignore': true, 'ts-nocheck': true },
      ],
      'no-restricted-syntax': ['error', ...strictSyntax],
      'no-restricted-properties': ['error', ...skippedTests],
      'no-restricted-globals': ['error', { name: 'Bun', message: runtimeMessage }],
      'no-restricted-imports': ['error', { paths: runtimeImports, patterns: moduleImports }],
    },
  },
  {
    files: ['src/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { paths: runtimeImports, patterns: [...moduleImports, enterModule] }],
    },
  },
  // A test reaches the file that it tests, behind its façade.
  {
    files: ['tests/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { paths: runtimeImports, patterns: [runtimeModules] }] },
  },
);
