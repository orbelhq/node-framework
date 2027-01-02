import assert from "node:assert/strict";
import { test } from "node:test";
import type { Endpoint } from "../../src/routing/endpoint.ts";
import { RouteTree } from "../../src/routing/route-tree.ts";
import { Router } from "../../src/routing/router.ts";
import {
  AddBook,
  BooksInMemory,
  bookQueries,
  CloseLibrary,
  RemoveBook,
  RemoveChapter,
} from "./library.ts";

const books = new BooksInMemory();

function library(): RouteTree {
  const endpoints: Endpoint[] = [];
  const route = new Router(endpoints);
  route.get("/v1/books", bookQueries.listBooks, books);
  route.post("/v1/books", new AddBook());
  route.get("/v1/books/{bookId}", bookQueries.getBook, books);
  route.delete("/v1/books/{bookId}", new RemoveBook());
  route.delete("/v1/books/{bookId}/chapters/{chapterId}", new RemoveChapter());
  route.post("/v1/books/search", new CloseLibrary());
  route.delete("/v1/books/search", new CloseLibrary());

  return new RouteTree(endpoints);
}

function found(method: string, path: string): readonly unknown[] {
  const place = library().find(method, path);

  return place === undefined
    ? []
    : [place.endpoint.method, place.endpoint.path, ...place.values];
}

for (const [asked, expected] of [
  ["GET /v1/books", ["GET", "/v1/books"]],
  ["HEAD /v1/books", ["GET", "/v1/books"]],
  ["GET /v1/books/7", ["GET", "/v1/books/{bookId}", "7"]],
  ["GET /v1/books/search", ["GET", "/v1/books/{bookId}", "search"]],
  ["POST /v1/books/search", ["POST", "/v1/books/search"]],
  ["GET /v1/books/%C3%A9%2F1", ["GET", "/v1/books/{bookId}", "é/1"]],
  ["GET /v1/books/100%", ["GET", "/v1/books/{bookId}", "100%"]],
  ["GET /v1/books/%ff", ["GET", "/v1/books/{bookId}", "\ud800"]],
  [
    "DELETE /v1/books/7/chapters/2",
    ["DELETE", "/v1/books/{bookId}/chapters/{chapterId}", "7", "2"],
  ],
  ["GET /v1/books/", []],
  ["GET /v1/books/7/", []],
  ["GET /v1/Books", []],
  ["GET /v1", []],
  ["GET /v1/books/7/chapters", []],
  ["GET /v1/books/7/chapters/2", []],
  ["GET v1/books", []],
  ["PUT /v1/books", []],
] as const) {
  test(`finds for ${asked}: ${expected.join(" ") || "nothing"}`, () => {
    const [method = "", path = ""] = asked.split(" ");

    assert.deepEqual(found(method, path), expected);
  });
}

test("says which methods an address takes", () => {
  const tree = library();

  assert.deepEqual(
    ["/v1/books", "/v1/books/7", "/v1/books/search", "/v1/shelves"].map(
      (path) => tree.methodsAt(path),
    ),
    [
      ["GET", "POST", "HEAD"],
      ["GET", "DELETE", "HEAD"],
      ["POST", "DELETE", "GET", "HEAD"],
      [],
    ],
  );
});

test("refuses at the start two routes with the same address", () => {
  const endpoints: Endpoint[] = [];
  const route = new Router(endpoints);
  route.get("/v1/books/{bookId}", bookQueries.getBook, books);
  route.get("/v1/books/{id}", bookQueries.getBook, books);

  assert.throws(() => new RouteTree(endpoints), {
    message:
      "GET /v1/books/{id}: it is the same address as /v1/books/{bookId}. Keep one.",
  });
});
