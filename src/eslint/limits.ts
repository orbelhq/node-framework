import js from '@eslint/js';
import type { Linter } from 'eslint';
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

// Three levels with a function literal among them; `max-depth` counts those of blocks alone.
const deepPaths = [
  [closures, blocksOrClosures, blocksOrClosures],
  [blocks, closures, blocksOrClosures],
  [blocks, blocks, closures],
];

/** The names and the shapes that no file has, for a rule that adds its own. */
export const strictSyntax = [
  {
    selector: `:matches(${boundNames.join(', ')})[name=/${vagueName}/]`,
    message: 'Vague name: say the role (AGENTS.md, Limits).',
  },
  {
    selector: ':matches(ImportExpression, TSImportType)',
    message: 'Import statically, at the top of the file: the imports show what a module depends on.',
  },
  ...deepPaths.map((path) => ({
    selector: `:function ${path.join(' ')}`,
    message: 'Nesting deeper than 2: a function literal counts as a block (AGENTS.md, Limits).',
  })),
];

const skippedTests = ['describe', 'it', 'test'].flatMap((object) =>
  ['only', 'skip', 'skipIf', 'todo', 'todoIf', 'if', 'failing'].map((property) => ({
    object,
    property,
    message: 'Every test runs and passes: no only, skip, todo or failing (AGENTS.md, Never).',
  })),
);

const runtimeMessage = 'The code runs on Node.js: use node: modules.';
/** Bun runs the tools; Node.js runs the code. */
export const runtimeImports = [{ name: 'bun', message: runtimeMessage }];
export const runtimeModules = { group: ['bun:*', '!bun:test'], message: runtimeMessage };
export const runtimeGlobals = [{ name: 'Bun', message: runtimeMessage }];
/** A path such as `./../http/response.ts` would hide where it goes from the patterns that refuse an import. */
export const detour = {
  regex: '^(?=\\.)(?!(\\./|(\\.\\./)+)([^./][^/]*/)*[^./][^/]*$)',
  message: 'Write the path without a detour: ./order.ts or ../domain/order.ts.',
};

const rules: Linter.RulesRecord = {
  complexity: ['error', { max: 5 }],
  'max-statements': ['error', { max: 12 }],
  'max-lines-per-function': ['error', { max: 20, skipBlankLines: false, skipComments: false, IIFEs: true }],
  'max-depth': ['error', { max: 2 }],
  'max-lines': ['error', { max: 300, skipBlankLines: false, skipComments: false }],
  'max-len': ['error', { code: 120 }],
  '@typescript-eslint/max-params': ['error', { max: 3 }],
  '@typescript-eslint/ban-ts-comment': [
    'error',
    { 'ts-check': false, 'ts-expect-error': true, 'ts-ignore': true, 'ts-nocheck': true },
  ],
  'no-restricted-syntax': ['error', ...strictSyntax],
  'no-restricted-properties': ['error', ...skippedTests],
  'no-restricted-globals': ['error', ...runtimeGlobals],
  'no-restricted-imports': ['error', { paths: runtimeImports, patterns: [runtimeModules, detour] }],
};

/** The limits of the code, the same in the framework and in a project, for the TypeScript files under a root. */
export function limits(root: string): Linter.Config[] {
  return [
    {
      linterOptions: {
        noInlineConfig: true,
        reportUnusedDisableDirectives: 'error',
        reportUnusedInlineConfigs: 'error',
      },
    },
    js.configs.recommended,
    // TypeScript checks the JavaScript too, so it has the rules of every other file.
    { ...(tseslint.configs.eslintRecommended as Linter.Config), files: ['**/*.js'] },
    ...(tseslint.configs.strictTypeChecked as Linter.Config[]),
    ...(tseslint.configs.stylisticTypeChecked as Linter.Config[]),
    { languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: root } }, rules },
  ];
}
