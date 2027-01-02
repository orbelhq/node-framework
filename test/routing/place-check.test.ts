import assert from "node:assert/strict";
import { test } from "node:test";
import { page } from "../../src/application/page.ts";
import { pageRequest } from "../../src/application/page-request.ts";
import { queries, read } from "../../src/application/read.ts";
import { view } from "../../src/application/view.ts";
import { text } from "../../src/domain/index.ts";
import { input } from "../../src/validation/input.ts";
import {
  AddBook,
  bookId,
  CloseLibrary,
  MarkChapter,
  RemoveBook,
  wrongRoutes,
} from "./library.ts";

const bookView = view({ id: bookId });
const wrong = queries({
  getPage: read(bookId, pageRequest, page(bookView)),
  inputFirst: read(pageRequest, bookId, bookView),
  listNotes: read(bookId, input({ page: pageRequest, note: text() }), bookView),
  getNote: read(bookId, input({ note: text() }), bookView),
});

const nobodyCalls = (): never => assert.fail();
const unused = {
  getPage: nobodyCalls,
  inputFirst: nobodyCalls,
  listNotes: nobodyCalls,
  getNote: nobodyCalls,
};

const IDS = "receives each value of the address in ids, in the same order";
const SECOND = "the first value of the address is in ids";
const HEADER = "names a field of the input that the address leaves free";

const WRONG = wrongRoutes({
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
  "an input before an identifier": [
    "its input comes last, after the identifiers",
    (route) => route.get("/v1/books/{bookId}", wrong.inputFirst, unused),
  ],
  "one header for two fields": [
    "one header gives two fields",
    (route) =>
      route
        .post("/v1/books", new AddBook())
        .header("X-Shelf", "shelf")
        .header("x-shelf", "title"),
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
});

for (const { name, start, isExpected } of WRONG) {
  test(`refuses ${name}`, () => {
    assert.throws(start, isExpected);
  });
}
