import assert from "node:assert/strict";
import { test } from "node:test";
import { page } from "../../src/application/page.ts";
import { pageRequest } from "../../src/application/page-request.ts";
import { queries, read } from "../../src/application/read.ts";
import { view } from "../../src/application/view.ts";
import {
  example,
  optional,
  text,
  ValueObject,
} from "../../src/domain/index.ts";
import { checkEndpoint } from "../../src/routing/route-check.ts";
import type { Router } from "../../src/routing/router.ts";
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
} from "./library.ts";

type Routes = (route: Router) => unknown;

const books = new BooksInMemory();
class Shelf extends ValueObject({ name: text() }) {}

const titleView = view({
  title: text(),
  place: Shelf,
  id: optional(bookId),
});
const wrong = queries({
  getTitle: read(titleView),
  listTitles: read(page(titleView)),
  getPage: read(bookId, pageRequest, page(titleView)),
  listNotes: read(bookId, input({ page: pageRequest }), titleView),
  getNote: read(bookId, input({ note: text() }), titleView),
});

const nobodyCalls = (): never => assert.fail();
const unused = {
  getTitle: nobodyCalls,
  listTitles: nobodyCalls,
  getPage: nobodyCalls,
  listNotes: nobodyCalls,
  getNote: nobodyCalls,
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

const ADDRESS_FIRST = /^(GET|POST) \//;
const PATH = "write the version, then plural names in small letters";
const IDS = "receives each value of the address in ids, in the same order";
const SECOND = "the first value of the address is in ids";
const HEADER = "names a field of the input that the address leaves free";

const WRONG: Readonly<Record<string, readonly [string, Routes]>> = {
  "an address without a version": [
    PATH,
    (route) => route.post("/books", new CloseLibrary()),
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
  "a value that the action does not receive": [
    IDS,
    (route) => route.post("/v1/books/{bookId}", new CloseLibrary()),
  ],
  "a value that the address does not have": [
    IDS,
    (route) => route.post("/v1/books", new RemoveBook()),
  ],
  "an input where the address has no value": [
    SECOND,
    (route) => route.post("/v1/books", new MarkChapter()),
  ],
  "a value that no field receives": [
    SECOND,
    (route) => route.post("/v1/a/{bookId}/b/{verseId}", new MarkChapter()),
  ],
  "a value that a field receives too": [
    SECOND,
    (route) => route.get("/v1/books/{note}", wrong.getNote, unused),
  ],
  "an input with nothing else than the address": [
    SECOND,
    (route) =>
      route.get("/v1/books/{bookId}/notes/{note}", wrong.getNote, unused),
  ],
  "a limit of a page in the address": [
    SECOND,
    (route) => route.get("/v1/books/{bookId}/{limit}", wrong.getPage, unused),
  ],
  "a page in the address": [
    SECOND,
    (route) => route.get("/v1/books/{bookId}/{page}", wrong.listNotes, unused),
  ],
  "a header for an unknown field": [
    HEADER,
    (route) => route.post("/v1/books", new AddBook()).header("X-Shop", "shop"),
  ],
  "a header for an action without an input": [
    HEADER,
    (route) =>
      route.post("/v1/library/close", new CloseLibrary()).header("X-A", "a"),
  ],
  "a header for a value of the address": [
    HEADER,
    (route) =>
      route
        .post("/v1/a/{bookId}/b/{chapterId}", new MarkChapter())
        .header("X-Chapter", "chapterId"),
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
    (route) => route.get("/v1/titles", wrong.listTitles, unused),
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
    'etag("shop") names a field',
    (route) => route.get("/v1/a/{id}", bookQueries.getBook, books).etag("shop"),
  ],
  "an ETag that is a value of the project": [
    'etag("place") names a field',
    (route) => route.get("/v1/title", wrong.getTitle, unused).etag("place"),
  ],
  "an ETag on a page": [
    'etag("version") names a field',
    (route) =>
      route.get("/v1/books", bookQueries.listBooks, books).etag("version"),
  ],
};

for (const [name, [correction, routes]] of Object.entries(WRONG)) {
  test(`refuses ${name}`, () => {
    assert.throws(
      () => checkEndpoint(endpointOf(routes)),
      (error: Error) =>
        ADDRESS_FIRST.test(error.message) && error.message.includes(correction),
    );
  });
}
