import { ESLint, type Linter } from 'eslint';
import tseslint from 'typescript-eslint';

/** The rules that a file breaks, by its code and its path. */
export type Rules = (code: string, filePath: string) => Promise<(string | null)[]>;

// Type-aware rules, that of the database too, need files on disk: the snippets of the tests are linted with every other
// rule of the configuration.
export function linterOf(root: string, rules: readonly Linter.Config[]): ESLint {
  return new ESLint({
    cwd: root,
    overrideConfigFile: true,
    overrideConfig: [
      ...rules,
      tseslint.configs.disableTypeChecked,
      { languageOptions: { parserOptions: { projectService: false } }, rules: { 'orbel/storage': 'off' } },
    ],
  });
}

export function rulesWith(linter: ESLint): Rules {
  return async (code, filePath) => {
    const [result] = await linter.lintText(`${code}\n`, { filePath });

    return result?.messages.map(({ ruleId }) => ruleId) ?? [];
  };
}

export function importing(path: string, name: string): string {
  return `import { ${name} } from '${path}';\nexport const used = ${name};`;
}
