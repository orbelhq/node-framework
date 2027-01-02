import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { test } from "node:test";

const IMPORT = /\bfrom "([^"]+)"|\bimport\(?\s*"([^"]+)"/g;
const ROOT = join(import.meta.dirname, "../../src");

/** Each line is a decision: does this folder need the other one? */
const ALLOWED: Readonly<Record<string, readonly string[]>> = {
  app: ["config", "http", "observability", "routing"],
  application: ["domain"],
  config: [],
  domain: [],
  http: [
    "application",
    "domain",
    "observability",
    "persistence",
    "routing",
    "validation",
  ],
  observability: [],
  persistence: ["application", "domain"],
  routing: ["application", "domain"],
  validation: ["application", "domain"],
};

/** Only a new identifier reads the time and the chance (C7). */
const OUTSIDE_OF_DOMAIN: Readonly<Record<string, readonly string[]>> = {
  "domain/identifier.ts": ["node:crypto"],
};

const TIME_OR_CHANCE = /\b(Date|Now|random|crypto|performance)\b/;
const OUTSIDE =
  /\b(process|fetch|set[A-Z]\w+|queueMicrotask|navigator|WebSocket|globalThis|console)\b/;

const files = globSync("*/**/*.ts", { cwd: ROOT }).sort();

function importsOf(file: string): readonly string[] {
  const code = readFileSync(join(ROOT, file), "utf8");

  return [...code.matchAll(IMPORT)].map(([, one, other]) => one ?? other ?? "");
}

function folderOf(path: string): string {
  return path.split(sep)[0] ?? "";
}

function usedFolders(file: string): readonly string[] {
  return importsOf(file)
    .filter((name) => name.startsWith("."))
    .map((name) => folderOf(join(dirname(file), name)))
    .filter((folder) => folder !== folderOf(file));
}

test("a folder uses only the folders that it is allowed to use", () => {
  const refused = files.flatMap((file) =>
    usedFolders(file)
      .filter((folder) => !ALLOWED[folderOf(file)]?.includes(folder))
      .map((folder) => `${file} uses ${folder}`),
  );

  assert.deepEqual(refused, []);
});

test("each folder has its line in the list", () => {
  assert.deepEqual(new Set(files.map(folderOf)), new Set(Object.keys(ALLOWED)));
});

test("the domain knows only the language", () => {
  const outside = files
    .filter((file) => folderOf(file) === "domain")
    .map(
      (file) =>
        [
          file,
          importsOf(file).filter((name) => !name.startsWith(".")),
        ] as const,
    )
    .filter(([, names]) => names.length > 0);

  assert.deepEqual(Object.fromEntries(outside), OUTSIDE_OF_DOMAIN);
});

test("the domain reads no time, no chance and nothing outside", () => {
  const readers = files
    .filter((file) => folderOf(file) === "domain")
    .filter((file) => {
      const code = readFileSync(join(ROOT, file), "utf8");

      return TIME_OR_CHANCE.test(code) || OUTSIDE.test(code);
    });

  assert.deepEqual(readers, ["domain/identifier.ts"]);
});
