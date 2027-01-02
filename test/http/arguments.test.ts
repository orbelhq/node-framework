import assert from "node:assert/strict";
import { test } from "node:test";
import { integer, ValueObject } from "../../src/domain/index.ts";
import { Arguments, type Received } from "../../src/http/arguments.ts";
import { Problem } from "../../src/http/problem.ts";
import { WrongRoute } from "../../src/routing/route.ts";
import type { Router } from "../../src/routing/router.ts";
import {
  AddBook,
  BooksInMemory,
  bookQueries,
  CloseLibrary,
  endpointOf,
  MarkChapter,
  RemoveBook,
} from "../routing/library.ts";

const books = new BooksInMemory();
const NOTHING: Received = {
  values: [],
  query: "",
  body: new Map(),
  headers: {},
};

const addBook = (route: Router): unknown =>
  route.post("/v1/books", new AddBook());
const listBooks = (route: Router): unknown =>
  route.get("/v1/books", bookQueries.listBooks, books).maxPageSize(500);
const markChapter = (route: Router): unknown =>
  route.post("/v1/books/{bookId}/chapters/{chapterId}/mark", new MarkChapter());
const removeBook = (route: Router): unknown =>
  route.delete("/v1/books/{bookId}", new RemoveBook());
const fromHeader = (route: Router): unknown =>
  route.post("/v1/books", new AddBook()).header("X-Shelf", "shelf");

function read(
  routes: (route: Router) => unknown,
  sent: Partial<Received>,
): readonly unknown[] {
  return new Arguments(endpointOf(routes)).read({ ...NOTHING, ...sent });
}

function faultsOf(
  routes: (route: Router) => unknown,
  sent: Partial<Received>,
): readonly string[] {
  try {
    read(routes, sent);
  } catch (error) {
    return error instanceof Problem ? sentFaults(error) : ["another error"];
  }

  return [];
}

function sentFaults(problem: Problem): readonly string[] {
  const { errors } = JSON.parse(problem.response().content);

  return errors.map(
    ({ field, code }: Record<string, string>) => `${field} ${code}`,
  );
}

test("gives the value of the address alone", () => {
  assert.deepEqual(read(removeBook, { values: ["7"] }), ["7"]);
});

test("gives nothing to an action that receives nothing", () => {
  const close = (route: Router): unknown =>
    route.post("/v1/library/close", new CloseLibrary());

  assert.deepEqual(read(close, {}), []);
  assert.deepEqual(faultsOf(close, { body: new Map([["a", 1]]) }), [
    "a unknown_field",
  ]);
});

test("gives the fields of a body", () => {
  assert.deepEqual(read(addBook, { body: new Map([["title", "Emma"]]) }), [
    { title: "Emma", shelf: null },
  ]);
});

test("gives the fields after the question mark of an address", () => {
  assert.deepEqual(read(listBooks, { query: "limit=500&shelf=new+books" }), [
    { page: { limit: 500, cursor: "" }, shelf: "new books" },
  ]);
  assert.deepEqual(faultsOf(listBooks, { query: "limit=501" }), [
    "limit out_of_range",
  ]);
});

test("gives the second value of the address in the input", () => {
  const sent = { values: ["7", "2"], body: new Map([["note", "read"]]) };

  assert.deepEqual(read(markChapter, sent), [
    "7",
    { chapterId: "2", note: "read" },
  ]);
});

test("reads the question mark of an address to delete something", () => {
  const unmark = (route: Router): unknown =>
    route.delete("/v1/books/{bookId}/chapters/{chapterId}", new MarkChapter());

  assert.deepEqual(read(unmark, { values: ["7", "2"], query: "note=old" }), [
    "7",
    { chapterId: "2", note: "old" },
  ]);
});

class Floor extends ValueObject({ number: integer() }) {}

class OpenFloor {
  readonly ids = [Floor] as const;

  run(): Promise<void> {
    return Promise.resolve();
  }
}

test("gives a number that the address holds", () => {
  const open = (route: Router): unknown =>
    route.post("/v1/floors/{floor}/open", new OpenFloor());

  assert.deepEqual(read(open, { values: ["12"] }), [new Floor({ number: 12 })]);
});

test("gives a field that a header holds", () => {
  const body = new Map([["title", "Emma"]]);
  const withHeader = (value: string): readonly unknown[] =>
    read(fromHeader, { body, headers: { "x-shelf": value } });

  assert.deepEqual(withHeader("new"), [{ title: "Emma", shelf: "new" }]);
  assert.deepEqual(withHeader("caf\u00c3\u00a9"), [
    { title: "Emma", shelf: "café" },
  ]);
  assert.deepEqual(withHeader(""), [{ title: "Emma", shelf: null }]);
});

const TITLE = ["title", "Emma"] as const;

test("names once a field that is wrong in two places", () => {
  const twice = new Map([["X-Shelf", "a"]]);

  assert.deepEqual(
    faultsOf(fromHeader, {
      query: "X-Shelf=a",
      body: new Map([TITLE, ...twice]),
    }),
    ["X-Shelf unknown_field"],
  );
});

for (const [name, routes, sent, field] of [
  [
    "an address in place of a body",
    addBook,
    { query: "title=Emma", body: new Map([TITLE]) },
    "title",
  ],
  [
    "a body in place of an address",
    listBooks,
    { body: new Map([["shelf", "a"]]) },
    "shelf",
  ],
  [
    "a body, when the address holds it",
    markChapter,
    {
      values: ["7", "2"],
      body: new Map([
        ["note", "a"],
        ["chapterId", "3"],
      ]),
    },
    "chapterId",
  ],
  [
    "a body, when a header holds it",
    fromHeader,
    { body: new Map([TITLE, ["X-Shelf", "a"]]) },
    "X-Shelf",
  ],
  [
    "the end of the address, when its path holds it",
    removeBook,
    { values: ["7"], query: "bookId=8" },
    "bookId",
  ],
] as const) {
  test(`refuses a field in ${name}`, () => {
    assert.deepEqual(faultsOf(routes, sent), [`${field} unknown_field`]);
  });
}

test("names every fault at once, in the address too", () => {
  assert.deepEqual(
    faultsOf(markChapter, {
      values: ["\ud800", "2"],
      query: "a=1",
      body: new Map([["color", "red"]]),
    }),
    [
      "bookId wrong_format",
      "a unknown_field",
      "note required",
      "color unknown_field",
    ],
  );
});

test("says which route has a header that another field already uses", () => {
  const routes = (route: Router): unknown =>
    route.post("/v1/books", new AddBook()).header("title", "shelf");

  assert.throws(
    () => new Arguments(endpointOf(routes)),
    (error: Error) =>
      error instanceof WrongRoute &&
      error.message.startsWith("POST /v1/books:") &&
      String(error.cause).includes('Two fields are sent as "title".'),
  );
});
