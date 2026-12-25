#!/bin/sh
# Installs the packed package in a new project, then compiles this project as Node.js and as a bundler resolve it, and
# runs it on Node.js. Then installs it again with pnpm, whose lockfile `orbel check` leaves alone.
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
	const own = ["@types/bun", "expect"];
	const others = Object.entries(devDependencies).filter(([name]) => !own.includes(name));
	const [archive] = [...new Bun.Glob("*.tgz").scanSync()];
	const dependencies = { ...Object.fromEntries(others), "@orbel/framework": `file:./${archive}` };
	console.log(JSON.stringify({ name: "consumer", private: true, type: "module", dependencies }, null, 2));
' "$root/package.json" >package.json
bun install --silent

for module in nodenext:nodenext esnext:bundler; do
	bunx tsc index.ts --noEmit --target es2024 --lib es2024 --types node --strict --exactOptionalPropertyTypes \
		--noUncheckedIndexedAccess --skipLibCheck false --module "${module%:*}" --moduleResolution "${module#*:}"
	echo "compiles with moduleResolution ${module#*:}"
done

node --enable-source-maps index.ts
echo "runs on Node.js $(node --version)"

# The command orbel looks for src/orbel.ts, and the step format reads the settings of Prettier.
rm -rf node_modules bun.lock
mkdir src
touch src/orbel.ts
cp "$root/.prettierrc.json" .
bunx pnpm@10 install --no-frozen-lockfile
cp pnpm-lock.yaml "$project/lockfile.before"
node_modules/.bin/orbel check format
cmp pnpm-lock.yaml "$project/lockfile.before"
echo "passes orbel check format with the lockfile of pnpm"
