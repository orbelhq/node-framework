#!/bin/sh
# Fails when the code quiets a check instead of fixing it. No justification makes a quieted check acceptable.
# tests/ pins the settings of every tool; this script guards what no linter sees, and the scripts that run the tests.
set -u

status=0
files=$(git ls-files --cached --others --exclude-standard)
code=$(printf '%s\n' "$files" | grep -E '\.(ts|tsx|mts|cts|js|mjs|cjs|json|jsonc|yml|yaml|toml)$')
tests=$(printf '%s\n' "$files" | grep -E '\.test\.ts$')

refuse() {
	printf '%s\n%s\n\n' "$1" "$2"
	status=1
}

directives=$(printf '%s\n' "$code" | xargs grep -nE \
	'eslint-(disable|enable)|/\* *eslint |oxlint-disable|biome-ignore|prettier-ignore|@ts-(ignore|expect-error|nocheck)|(c8|v8|istanbul|node:coverage) ignore' \
	2>/dev/null)
[ -z "$directives" ] || refuse 'A directive quiets a check: fix the cause instead.' "$directives"

skips=$(printf '%s\n' "$tests" | xargs grep -nE '\.(only|skip|skipIf|todo|todoIf|if|failing)\(|\bx(it|test|describe)\b' 2>/dev/null)
[ -z "$skips" ] || refuse 'Every test runs and passes: no only, skip, todo or failing.' "$skips"

configs=$(printf '%s\n' "$files" |
	grep -E '(^|/)(eslint\.config\.[a-z]+|\.eslint(rc.*|ignore)|\.oxlintrc.*|oxlint\.json|biome\.jsonc?|tsconfig.*\.json|bunfig\.toml|\.prettier(rc.*|ignore)|prettier\.config\.[a-z]+)$' |
	grep -vxE 'eslint\.config\.ts|tsconfig\.json|bunfig\.toml|\.prettierrc\.json')
[ -z "$configs" ] || refuse 'One configuration of each tool, at the root, and no ignore file: remove these.' "$configs"

# `Data` is the name of a module in the reference schema (REFERENCE-SCHEMA.md, The tree of a core): what is in it still has a role.
vague=$(printf '%s\n' "$files" | sed -E 's#^(src|tests)/data/#\1/#' | grep -iE '(^|[/._-])(data|items?|temp|tmp|helpers?|managers?|utils?|foo|bar|baz)([/._-]|$)')
[ -z "$vague" ] || refuse 'A file or folder has a vague name: say its role.' "$vague"

misplaced=$(printf '%s\n' "$tests" | grep -vE '^tests/')
[ -z "$misplaced" ] || refuse 'Every test is in tests/, which has the folders of src/.' "$misplaced"

# The façade of a module that no project imports has nothing to test: the types check its exports.
for source in $(printf '%s\n' "$files" | grep -E '^src/.*\.(ts|js)$'); do
	case "$source" in src/*/index.ts) grep -qF "\"./$source\"" package.json || continue ;; esac
	unit="tests/${source#src/}"
	grep -qF "/$source'" "${unit%.*}.test.ts" 2>/dev/null ||
		refuse 'A source file has no test in tests/ that imports it (coverage only sees loaded files).' "$source"
done

# The settings tests run only if these scripts stay as they are.
for script in \
	'"check": "bun run format && bun run types && bun run lint && bun run guard && bun run test && bun run audit",' \
	'"format": "prettier --check .",' '"types": "tsc --noEmit",' '"lint": "bun --bun eslint --max-warnings 0 .",' \
	'"guard": "sh scripts/guard.sh",' '"test": "bun test",' '"audit": "bun audit",'; do
	grep -qF "$script" package.json || refuse 'A script of package.json was changed: it must stay as it is.' "$script"
done

exit "$status"
