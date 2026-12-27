import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, posix } from 'node:path';

import { type Ended, runProcess } from './processes.ts';
import { looseSettings } from './settings.ts';

/** The files of a project that Git knows, by path from its root, and what they hold. */
interface Sources {
  readonly paths: readonly string[];
  readonly read: (path: string) => string;
}

/** What a rule refuses, and where. */
interface Refusal {
  readonly message: string;
  readonly found: readonly string[];
}

type Rule = (sources: Sources) => Refusal;

const codeFile = /\.(ts|tsx|mts|cts|js|mjs|cjs|json|jsonc|yml|yaml|toml)$/;
const testFile = '.test.ts';
const quietly = [
  /(eslint|oxlint)-(disable|enable)|\/\* *eslint |(biome|prettier)-ignore/,
  /@ts-(ignore|expect-error|nocheck)|(c8|v8|istanbul|node:coverage) ignore/,
];
const leftOut = [/\.(only|skip|todo|expectFailure)\(/];
const toolConfigs = [
  /(^|\/)(eslint\.config\.[a-z]+|\.eslint(rc.*|ignore)|\.oxlintrc.*|oxlint\.json|biome\.jsonc?)$/,
  /(^|\/)(tsconfig.*\.json|\.prettier(rc.*|ignore)|prettier\.config\.[a-z]+)$/,
];
const ownConfigs = ['eslint.config.ts', 'tsconfig.json', '.prettierrc.json'];
const vagueName = /(^|[/._-])(data|items?|temp|tmp|helpers?|managers?|utils?|foo|bar|baz)([/._-]|$)/i;
const domainFolder = /^src\/[a-z][a-z0-9-]*(\/(domain|application|infrastructure|interfaces))?$/;
// The name of a role may follow that of the model: user.service.ts.
const domainFile = /^[a-z][a-z0-9-]*(\.(routes|controller|params|response|service|module|webhooks))?\.ts$/;
// The jobs of a domain in layers are an adapter: they call a use case.
const jobFile = /^src\/[a-z][a-z0-9-]*\/(infrastructure\/)?([a-z][a-z0-9-]*\.)?jobs?\.ts$/;
const besideLayers = /^([^.]+\.)?(module|service|webhooks)\.ts$/;
const layerFile = /^(src\/[^/]+\/)(domain|application|infrastructure|interfaces)\//;
const sourceFile = /^(src|bootstrap)\/.*\.ts$/;
// Orbel finds these, right in the folder of a domain, and bootstrap/app.ts is what starts it.
const entryFile = /^(bootstrap\/app|src\/[^/]+\/([^/]+\.)?(routes|module|jobs)|src\/main)\.ts$/;
const seedFile = /^database\/seeds\/.*\.ts$/;

function matches(patterns: readonly RegExp[], text: string): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

/** The lines of the files that match, as `path:line:text`. */
function linesWith(patterns: readonly RegExp[], { read }: Sources, paths: readonly string[]): readonly string[] {
  return paths.flatMap((path) =>
    read(path)
      .split('\n')
      .flatMap((line, index) => (matches(patterns, line) ? [`${path}:${String(index + 1)}:${line}`] : [])),
  );
}

const directives: Rule = (sources) => ({
  message: 'A directive quiets a check: fix the cause instead.',
  found: linesWith(
    quietly,
    sources,
    sources.paths.filter((path) => codeFile.test(path)),
  ),
});

const skips: Rule = (sources) => ({
  message: 'Every test runs and passes: no only, skip, todo or expectFailure.',
  found: linesWith(
    leftOut,
    sources,
    sources.paths.filter((path) => path.endsWith(testFile)),
  ),
});

const configs: Rule = ({ paths }) => ({
  message: 'One configuration of each tool, at the root, and no ignore file: remove these.',
  found: paths.filter((path) => matches(toolConfigs, path) && !ownConfigs.includes(path)),
});

const settings: Rule = ({ read }) => ({
  message: 'A setting of a check was loosened: put it back.',
  found: looseSettings(read),
});

// The skill `orbel-data` has the name of the module of the framework.
const vagueNames: Rule = ({ paths }) => ({
  message: 'A file or folder has a vague name: say its role.',
  found: paths.filter((path) => vagueName.test(path) && !path.startsWith('.ai/skills/orbel-data/')),
});

function isInPlace(path: string): boolean {
  return jobFile.test(path) || (domainFolder.test(dirname(path)) && domainFile.test(basename(path)));
}

const layout: Rule = ({ paths }) => ({
  message: 'A domain is a folder of src/: a file per role, or domain, application, infrastructure and interfaces.',
  found: paths.filter((path) => /^src\/.+\//.test(path) && !isInPlace(path)),
});

// A domain in layers holds beside them its module, and its service when another domain calls it.
const mixedDomains: Rule = ({ paths }) => {
  const layered = new Set(paths.flatMap((path) => layerFile.exec(path)?.[1] ?? []));

  return {
    message: 'A domain is flat or in layers, not both: put these files in a layer.',
    found: paths.filter((path) => layered.has(`${dirname(path)}/`) && !besideLayers.test(basename(path))),
  };
};

const misplacedTests: Rule = ({ paths }) => ({
  message: 'Every test is in tests/: feature/ calls the API, a file per domain.',
  found: paths.filter((path) => path.endsWith(testFile) && !/^(examples\/[a-z]+\/)?tests\//.test(path)),
});

/** The files that a file imports, by path from the root. */
function importsOf(path: string, { read }: Sources): readonly string[] {
  return Array.from(read(path).matchAll(/from '(\.[^']*)'/g), ([, target]) =>
    posix.join(posix.dirname(path), String(target)),
  );
}

/** The files that the code of the project imports. */
function importedIn(sources: Sources): ReadonlySet<string> {
  const code = sources.paths.filter((path) => codeFile.test(path));

  return new Set(code.flatMap((path) => importsOf(path, sources)));
}

// Coverage only sees the files that a test loads: testClient() loads the entries of the domains, app.seed() the seeds,
// and a test starts src/main.ts as a process.
const unimported: Rule = (sources) => {
  const imported = importedIn(sources);

  return {
    message: 'Nothing imports these files: import them in their domain, in bootstrap/app.ts, or remove them.',
    found: sources.paths.filter((path) => sourceFile.test(path) && !entryFile.test(path) && !imported.has(path)),
  };
};

/** Whether a test runs the whole folder of the seeds, which a list of them in `bootstrap/` replaces. */
function runsSeeds(sources: Sources): boolean {
  const tests = sources.paths.filter((path) => path.endsWith(testFile));
  const bootstrap = sources.paths.filter((path) => path.startsWith('bootstrap/'));

  const lists = linesWith([/\.seeds\(/], sources, bootstrap);

  return lists.length === 0 && linesWith([/\.seed\(/], sources, tests).length > 0;
}

const unrunSeeds: Rule = (sources) => {
  const imported = importedIn(sources);

  return {
    message: 'No test runs these seeds: call app.seed() in a test, and name all of them in app.seeds(...), or none.',
    found: runsSeeds(sources) ? [] : sources.paths.filter((path) => seedFile.test(path) && !imported.has(path)),
  };
};

const rules: readonly Rule[] = [
  directives,
  skips,
  configs,
  settings,
  vagueNames,
  layout,
  mixedDomains,
  misplacedTests,
  unimported,
  unrunSeeds,
];

function sourcesOf(root: string, listed: string): Sources {
  return {
    // Git still lists a file that was deleted and not staged.
    paths: listed.split('\0').filter((path) => path !== '' && existsSync(join(root, path))),
    read: (path) => readFileSync(join(root, path), 'utf8'),
  };
}

/** Refuses what no tool sees: a check that the code or a setting quiets, and a file out of its place. */
export function guard(root: string): Ended {
  const listed = runProcess(root, ['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], 'pipe');

  if (listed.code !== 0) {
    return listed;
  }

  const sources = sourcesOf(root, listed.output);
  const refusals = rules.map((rule) => rule(sources)).filter(({ found }) => found.length > 0);
  const output = refusals.map(({ message, found }) => [message, ...found, ''].join('\n')).join('\n');

  return { code: refusals.length === 0 ? 0 : 1, output };
}
