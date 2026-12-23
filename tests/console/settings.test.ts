import { expect, test } from 'bun:test';

import { looseSettings } from '../../src/console/settings.ts';
import { settingsFiles } from './sources.ts';

function looseWith(path: string, text: string): readonly string[] {
  const files: Readonly<Record<string, string>> = { ...settingsFiles, [path]: text };

  return looseSettings((name) => String(files[name]));
}

test('the settings of a new project are strict', () => {
  expect(looseWith('package.json', '{}')).toEqual([]);
});

test.each([
  ['"strict":true', '"strict":false', '"strict" is true'],
  ['"noUnusedLocals":true,', '', '"noUnusedLocals" is true'],
  ['"skipLibCheck":false', '"skipLibCheck":true', '"skipLibCheck" is false'],
  ['"tests",', '', '"include" is ["src","bootstrap","database","tests","*.ts"]'],
  ['"include"', '"exclude":["src"],"include"', '"exclude" is left out'],
])('tsconfig.json with %s as %s is refused', (strict, loose, said) => {
  const text = settingsFiles['tsconfig.json'].replace(strict, loose);

  expect(looseWith('tsconfig.json', text)).toEqual([`tsconfig.json: ${said}`]);
});

test('a tsconfig.json without options is refused for each one', () => {
  expect(looseWith('tsconfig.json', '{}')).toHaveLength(17);
});

test('Prettier keeps its settings, in .prettierrc.json alone', () => {
  expect(looseWith('.prettierrc.json', '{"printWidth":200}')).toEqual([
    '.prettierrc.json: it is {"printWidth":120,"singleQuote":true}',
  ]);
  expect(looseWith('package.json', '{"prettier":{}}')).toEqual([
    'package.json: "prettier" is left out, for .prettierrc.json',
  ]);
});
