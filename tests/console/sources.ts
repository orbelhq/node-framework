import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** The settings of a new project, by path from its root. */
export const settingsFiles = {
  'package.json': '{}',
  '.prettierrc.json': '{"printWidth":120,"singleQuote":true}',
  'tsconfig.json': JSON.stringify({
    compilerOptions: {
      strict: true,
      exactOptionalPropertyTypes: true,
      noUncheckedIndexedAccess: true,
      noImplicitOverride: true,
      noImplicitReturns: true,
      noFallthroughCasesInSwitch: true,
      noPropertyAccessFromIndexSignature: true,
      noUnusedLocals: true,
      noUnusedParameters: true,
      erasableSyntaxOnly: true,
      verbatimModuleSyntax: true,
      isolatedModules: true,
      forceConsistentCasingInFileNames: true,
      allowUnreachableCode: false,
      allowUnusedLabels: false,
      skipLibCheck: false,
    },
    include: ['src', 'bootstrap', 'database', 'tests', '*.ts'],
  }),
};

/** A project in a new folder that Git knows: its settings, and the files given. */
export function projectWith(files: Readonly<Record<string, string>> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'orbel-'));

  spawnSync('git', ['init', '--quiet'], { cwd: root });
  Object.entries({ ...settingsFiles, ...files }).forEach(([path, text]) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  });

  return root;
}
