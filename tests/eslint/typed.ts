import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';

import { ESLint } from 'eslint';
import ts from 'typescript';

import { project } from '../../src/eslint/project.ts';

/** The files of a project, by their path. The rule refuses each line that ends with `// refused`, and no other. */
export type Files = Readonly<Record<string, string>>;

const mark = '// refused';
const packages = ['@types', 'drizzle-orm', 'kysely', 'pg', 'zod'];
const settings = {
  compilerOptions: {
    target: 'es2024',
    lib: ['es2024'],
    module: 'nodenext',
    types: ['node'],
    allowImportingTsExtensions: true,
    noEmit: true,
    strict: true,
  },
  include: ['src', 'bootstrap', 'database'],
};

function writeProject(root: string, files: Files): void {
  mkdirSync(join(root, 'node_modules/@orbel'), { recursive: true });
  symlinkSync(resolve('.'), join(root, 'node_modules/@orbel/framework'));
  packages.forEach((name) => {
    symlinkSync(resolve('node_modules', name), join(root, 'node_modules', name));
  });

  for (const [path, code] of Object.entries({ ...files, 'tsconfig.json': JSON.stringify(settings) })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), code);
  }
}

function markedIn(files: Files): readonly string[] {
  return Object.entries(files).flatMap(([path, code]) =>
    code.split('\n').flatMap((line, index) => (line.endsWith(mark) ? [`${path}:${String(index + 1)}`] : [])),
  );
}

/** Writes a project of its own, whose types load far sooner than those of this repository. Gives its folder. */
export function projectOf(files: Files): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'orbel-')));

  writeProject(root, files);

  return root;
}

/** A project that TypeScript read, without ESLint, for a test of one part of the rule. */
export class ReadProject {
  readonly root: string;
  readonly checker: ts.TypeChecker;
  readonly #program: ts.Program;

  constructor(files: Files) {
    this.root = projectOf(files);

    const { options } = ts.convertCompilerOptionsFromJson(settings.compilerOptions, this.root);
    const paths = Object.keys(files).map((path) => join(this.root, path));

    this.#program = ts.createProgram(paths, options);
    this.checker = this.#program.getTypeChecker();
    rmSync(this.root, { recursive: true });
  }

  fileAt(path: string): ts.SourceFile {
    const file = this.#program.getSourceFile(join(this.root, path));

    if (file === undefined) {
      throw new Error(`The project has no ${path}.`);
    }

    return file;
  }

  /** The name that a file declares at its top. */
  symbolOf(path: string, name: string): ts.Symbol {
    const symbol = this.checker
      .getSymbolsInScope(this.fileAt(path), ts.SymbolFlags.Value)
      .find((declared) => declared.name === name);

    if (symbol === undefined) {
      throw new Error(`${path} declares no ${name}.`);
    }

    return symbol;
  }

  typeOf(path: string, name: string): ts.Type {
    return this.checker.getTypeOfSymbol(this.symbolOf(path, name));
  }
}

async function refusedIn(files: Files): Promise<readonly string[]> {
  const root = projectOf(files);
  const linter = new ESLint({ cwd: root, overrideConfigFile: true, overrideConfig: project(root) });
  const results = await linter.lintFiles(Object.keys(files));

  rmSync(root, { recursive: true });

  return results.flatMap(({ filePath, messages }) =>
    messages
      .filter(({ ruleId, fatal }) => ruleId === 'orbel/storage' || fatal)
      .map(({ line }) => `${relative(root, filePath)}:${String(line)}`),
  );
}

/** The lines of each case, by its name. */
type Lines = Readonly<Record<string, readonly string[]>>;

// Each case has its own domains: `src/users/` becomes `src/users-3/`.
function withOwnDomains(files: Files, index: number): Files {
  const own = (text: string): string => text.replaceAll(/(?<=src\/|\.\.\/)(users|orders)\//g, `$1-${String(index)}/`);

  return Object.fromEntries(Object.entries(files).map(([path, code]) => [own(path), own(code)]));
}

function linesIn(files: Files, lines: readonly string[]): readonly string[] {
  return [...new Set(lines)].filter((line) => line.slice(0, line.lastIndexOf(':')) in files).sort();
}

/** The lines that the rule refuses, and those that a comment marks, in cases that share one project on the disk. */
export async function linesOf(cases: Readonly<Record<string, Files>>): Promise<{ refused: Lines; marked: Lines }> {
  const own = Object.entries(cases).map(([name, files], index) => [name, withOwnDomains(files, index)] as const);
  const all = Object.assign({}, ...own.map(([, files]) => files)) as Files;
  const refused = await refusedIn(all);
  const byCase = (lines: readonly string[]): Lines =>
    Object.fromEntries(own.map(([name, files]) => [name, linesIn(files, lines)]));

  return { refused: byCase(refused), marked: byCase(markedIn(all)) };
}
