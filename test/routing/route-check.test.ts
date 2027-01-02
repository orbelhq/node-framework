import assert from "node:assert/strict";
import { test } from "node:test";
import { page } from "../../src/application/page.ts";
import { queries, read } from "../../src/application/read.ts";
import { view } from "../../src/application/view.ts";
import {
  example,
  optional,
  text,
  ValueObject,
} from "../../src/domain/index.ts";
import { checkEndpoint } from "../../src/routing/route-check.ts";
import { input } from "../../src/validation/input.ts";
import {
  AddBook,
  BooksInMemory,
  bookId,
  bookQueries,
  CloseLibrary,
  endpointOf,
  MarkChapter,
  RemoveBook,
  RemoveChapter,
  type Routes,
  wrongRoutes,
} from "./library.ts";

const books = new BooksInMemory();
class Shelf extends ValueObject({ name: text() }) {}

const titleView = view({
  title: text(),
  place: Shelf,
  id: optional(bookId),
});
const shelfQueries = queries({
  getTitle: read(titleView),
  listTitles: read(page(titleView)),
});

const nobodyCalls = (): never => assert.fail();
const unused = {
  getTitle: nobodyCalls,
  listTitles: nobodyCalls,
};

const RIGHT: Readonly<Record<string, Routes>> = {
  "a list": (route) =>
    route.get("/v1/books", bookQueries.listBooks, books).maxPageSize(500),
  "a version in an ETag": (route) =>
    route.get("/v1/books/{bookId}", bookQueries.getBook, books).etag("version"),
  "an action that creates": (route) =>
    route.post("/v1/books", new AddBook(), 201).header("X-Shelf", "shelf"),
  "an action that says nothing": (route) =>
    route.post("/v1/library/close", new CloseLibrary(), 204),
  "two values in ids": (route) =>
    route.delete(
      "/v1/books/{bookId}/chapters/{chapterId}",
      new RemoveChapter(),
    ),
  "the second value in the input": (route) =>
    route.post(
      "/v1/books/{bookId}/chapters/{chapterId}/mark",
      new MarkChapter(),
    ),
  "words with a dash": (route) =>
    route.post("/v12/late-books/{bookId}", new RemoveBook()),
  "a value of the project in the address": (route) =>
    route.get(
      "/v1/shelves/{shelf}",
      queries({ getShelf: read(Shelf, titleView) }).getShelf,
      { getShelf: nobodyCalls },
    ),
  "a value of the project, then an input": (route) =>
    route.get(
      "/v1/shelves/{shelf}",
      queries({ getShelf: read(Shelf, input({ note: text() }), titleView) })
        .getShelf,
      { getShelf: nobodyCalls },
    ),
  "a value of the project as the input": (route) =>
    route.post("/v1/shelves", { input: Shelf, run: nobodyCalls }),
  "an identifier with an example": (route) =>
    route.get(
      "/v1/books",
      queries({
        listBooks: read(page(view({ id: example(bookId, bookId.of("7")) }))),
      }).listBooks,
      { listBooks: (): never => assert.fail() },
    ),
};

for (const [name, routes] of Object.entries(RIGHT)) {
  test(`accepts ${name}`, () => {
    assert.doesNotThrow(() => checkEndpoint(endpointOf(routes)));
  });
}

const PATH = "write the version, then plural names in small letters";

const WRONG = wrongRoutes({
  "an address without a version": [
    PATH,
    (route) => route.post("/books", new CloseLibrary()),
  ],
  "version zero": [
    PATH,
    (route) => route.post("/v0/books", new CloseLibrary()),
  ],
  "two dashes in an address": [
    PATH,
    (route) => route.post("/v1/late--books", new CloseLibrary()),
  ],
  "capitals in an address": [
    PATH,
    (route) => route.post("/v1/Books", new CloseLibrary()),
  ],
  "a slash at the end": [
    PATH,
    (route) => route.post("/v1/books/", new CloseLibrary()),
  ],
  "the same value twice in an address": [
    PATH,
    (route) => route.post("/v1/a/{id}/b/{id}", new RemoveChapter()),
  ],
  "204 with a view": [
    "204 has no content",
    (route) => route.post("/v1/books", new AddBook(), 204),
  ],
  "201 without an id": [
    "Location ends with it",
    (route) => route.post("/v1/library", new CloseLibrary(), 201),
  ],
  "a page without an id": [
    "the next page starts after it",
    (route) => route.get("/v1/titles", shelfQueries.listTitles, unused),
  ],
  "a size of page for something else": [
    "maxPageSize() is for a list",
    (route) => route.post("/v1/books", new AddBook()).maxPageSize(50),
  ],
  "an ETag that is not a number": [
    'etag("title") names a field',
    (route) =>
      route.get("/v1/a/{id}", bookQueries.getBook, books).etag("title"),
  ],
  "an ETag that the view does not have": [
    'etag("__proto__") names a field',
    (route) =>
      route.get("/v1/a/{id}", bookQueries.getBook, books).etag("__proto__"),
  ],
  "an ETag that is a value of the project": [
    'etag("place") names a field',
    (route) =>
      route.get("/v1/title", shelfQueries.getTitle, unused).etag("place"),
  ],
  "an ETag on a page": [
    'etag("version") names a field',
    (route) =>
      route.get("/v1/books", bookQueries.listBooks, books).etag("version"),
  ],
});

for (const { name, start, isExpected } of WRONG) {
  test(`refuses ${name}`, () => {
    assert.throws(start, isExpected);
  });
}
