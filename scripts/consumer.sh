#!/bin/sh
# Installs the packed package in a new project, then compiles this project as Node.js and as a bundler resolve it, and
# runs it on Node.js.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
project=$(mktemp -d)
trap 'rm -rf "$project"' EXIT

(cd "$root" && sh scripts/pack.sh "$project")
cp "$root/servers/consumer/index.ts" "$project/"
cd "$project"

# The versions of this repository, for what a project installs beside the package.
bun -e '
	const { devDependencies } = await Bun.file(process.argv[1]).json();
	const own = ["@types/bun", "expect", "prettier"];
	const others = Object.entries(devDependencies).filter(([name]) => !own.includes(name));
	const [archive] = [...new Bun.Glob("*.tgz").scanSync()];
	const dependencies = { ...Object.fromEntries(others), "@orbel/framework": `file:./${archive}` };
	console.log(JSON.stringify({ name: "consumer", private: true, type: "module", dependencies }));
' "$root/package.json" >package.json
bun install --silent

for module in nodenext:nodenext esnext:bundler; do
	bunx tsc index.ts --noEmit --target es2024 --lib es2024 --types node --strict --exactOptionalPropertyTypes \
		--noUncheckedIndexedAccess --skipLibCheck false --module "${module%:*}" --moduleResolution "${module#*:}"
	echo "compiles with moduleResolution ${module#*:}"
done

node --enable-source-maps index.ts
echo "runs on Node.js $(node --version)"
