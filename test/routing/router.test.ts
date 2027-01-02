import assert from "node:assert/strict";
import { test } from "node:test";
import type { Endpoint } from "../../src/routing/endpoint.ts";
import type { Route } from "../../src/routing/route.ts";
import { WrongRoute } from "../../src/routing/route.ts";
import { Router } from "../../src/routing/router.ts";
import {
  AddBook,
  ANN,
  BooksInMemory,
  bookId,
  bookQueries,
  endpointOf,
  endpointsOf,
  RemoveBook,
} from "./library.ts";

const books = new BooksInMemory();

test("keeps the method, the address and the status of each route", () => {
  const endpoints = endpointsOf((route) => {
    route.get("/v1/books/{bookId}", bookQueries.getBook, books);
    route.search("/v1/books", bookQueries.listBooks, books);
    route.post("/v1/books", new AddBook(), 201);
    route.patch("/v1/books/{bookId}", new RemoveBook());
    route.delete("/v1/books/{bookId}", new RemoveBook());
  });

  assert.deepEqual(endpoints.map(described), [
    "GET /v1/books/{bookId} 200 read",
    "POST /v1/books/search 200 read",
    "POST /v1/books 201 change",
    "PATCH /v1/books/{bookId} 200 change",
    "DELETE /v1/books/{bookId} 200 change",
  ]);
});

function described({ method, path, status, isRead }: Endpoint): string {
  return [method, path, status, isRead ? "read" : "change"].join(" ");
}

test("runs the read that the route names", async () => {
  const { call } = endpointOf((route) =>
    route.get("/v1/books/{bookId}", bookQueries.getBook, books),
  );

  assert.deepEqual(
    await call.run(ANN, ["9"]),
    await books.getBook(ANN, bookId.of("9")),
  );
});

test("runs the action with what it receives", async () => {
  const action = new RemoveBook();
  const { call } = endpointOf((route) =>
    route.delete("/v1/books/{bookId}", action),
  );
  await call.run(ANN, ["9"]);

  assert.deepEqual(action.received, ["9"]);
});

test("has the usual limits, and nobody enters without signing in", () => {
  const { conditions } = endpointOf((route) =>
    route.post("/v1/books", new AddBook()),
  );

  assert.deepEqual(
    { ...conditions },
    {
      access: "signed-in",
      maxBytes: 2 ** 20,
      maxPage: 100,
      seconds: 30,
      etag: undefined,
      headers: new Map(),
    },
  );
});

test("changes what the words of the route say", () => {
  const { conditions } = endpointOf((route) =>
    route
      .get("/v1/books", bookQueries.listBooks, books)
      .public()
      .etag("version")
      .header("X-Shelf", "shelf"),
  );

  assert.deepEqual(
    [conditions.access, conditions.etag, [...conditions.headers]],
    ["public", "version", [["shelf", "X-Shelf"]]],
  );
});

test("accepts the largest limits", () => {
  const { conditions } = endpointOf((route) =>
    route
      .get("/v1/books", bookQueries.listBooks, books)
      .maxBody("50 MB")
      .timeout("5 minutes")
      .maxPageSize(1000),
  );

  assert.deepEqual(
    [conditions.maxBytes, conditions.seconds, conditions.maxPage],
    [50 * 2 ** 20, 300, 1000],
  );
});

test("accepts a size in kilobytes", () => {
  const { conditions } = endpointOf((route) =>
    route.post("/v1/books", new AddBook()).maxBody("500 KB"),
  );

  assert.equal(conditions.maxBytes, 500 * 1024);
});

test("accepts the smallest limits", () => {
  const { conditions } = endpointOf((route) =>
    route
      .post("/v1/books", new AddBook())
      .maxBody("1 KB")
      .timeout("1 second")
      .maxPageSize(1),
  );

  assert.deepEqual(
    [conditions.maxBytes, conditions.seconds, conditions.maxPage],
    [1024, 1, 1],
  );
});

const WRONG_LIMITS: Readonly<Record<string, (route: Route) => unknown>> = {
  "a body of 51 MB": (route) => route.maxBody("51 MB"),
  "a body of 0 KB": (route) => route.maxBody("0 KB"),
  "a body in bytes": (route) => route.maxBody("5000"),
  "a body in another unit": (route) => route.maxBody("1 GB"),
  "a timeout of 301 seconds": (route) => route.timeout("301 seconds"),
  "a timeout of 6 minutes": (route) => route.timeout("6 minutes"),
  "a timeout without a unit": (route) => route.timeout("30"),
  "a header without a name": (route) => route.header("", "title"),
  "a header with a space": (route) => route.header("X Shelf", "shelf"),
  "a header with a line break": (route) => route.header("X-A\n", "shelf"),
  "a page of nothing": (route) => route.maxPageSize(0),
  "a page of 1,001 items": (route) => route.maxPageSize(1001),
  "a page of one item and a half": (route) => route.maxPageSize(1.5),
};

for (const [name, say] of Object.entries(WRONG_LIMITS)) {
  test(`refuses ${name}`, () => {
    const route = new Router([]).post("/v1/books", new AddBook());

    assert.throws(() => say(route), WrongRoute);
  });
}
