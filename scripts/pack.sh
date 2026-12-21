#!/bin/sh
# Builds the package that projects install into the folder given: sh scripts/pack.sh <folder>.
# Node.js does not strip the types of a dependency, so the package holds JavaScript and its declarations.
set -eu

target=$(cd "$1" && pwd)
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT

bunx tsc --noEmit false --declaration --rewriteRelativeImportExtensions --outDir "$build/all"
mkdir "$build/package"
cp -R "$build/all/src" "$build/package/src"
find "$build/package/src" -name '*.test.*' -delete
cp LICENSE README.md "$build/package/"

# The manifest of the package: the entry points are the built files, and nothing of the repository's own tools.
bun -e '
	const { devDependencies, packageManager, private: _, scripts, ...manifest } = await Bun.file("package.json").json();
	const built = (paths) => JSON.parse(JSON.stringify(paths).replaceAll(".ts\"", ".js\""));
	manifest.exports = built(manifest.exports);
	manifest.bin = built(manifest.bin);
	console.log(JSON.stringify(manifest, null, 2));
' >"$build/package/package.json"

(cd "$build/package" && bun pm pack --quiet --destination "$target")
