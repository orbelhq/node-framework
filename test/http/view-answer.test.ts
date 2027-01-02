import assert from "node:assert/strict";
import { test } from "node:test";
import { queries, read } from "../../src/application/read.ts";
import { view } from "../../src/application/view.ts";
import {
  Decimal,
  decimal,
  integer,
  list,
  optional,
  text,
  time,
  ValueObject,
} from "../../src/domain/index.ts";
import { answerWith } from "../../src/http/view-answer.ts";
import {
  AddBook,
  ANN,
  BooksInMemory,
  bookId,
  bookQueries,
  endpointOf,
  RemoveBook,
} from "../routing/library.ts";

const EMMA = {
  id: bookId.of("7/é"),
  title: "Emma",
  version: 3,
  addedAt: ANN.now,
  shelf: null,
};
const EMMA_IN_JSON =
  '{"id":"7/é","title":"Emma","version":3,"addedAt":"2027-01-05T09:00:00.000Z","shelf":null}';

const addBook = endpointOf((route) =>
  route.post("/v1/books", new AddBook(), 201),
);
const listBooks = endpointOf((route) =>
  route.get("/v1/books", bookQueries.listBooks, new BooksInMemory()),
);

test("answers without content when the action gives nothing back", () => {
  const endpoint = endpointOf((route) =>
    route.delete("/v1/books/{bookId}", new RemoveBook()),
  );

  assert.deepEqual(answerWith(undefined, "/v1/books/7", endpoint), {
    status: 204,
    content: "",
    headers: new Map(),
  });
});

test("says where the created thing is", () => {
  assert.deepEqual(answerWith(EMMA, "/v1/books", addBook), {
    status: 201,
    content: EMMA_IN_JSON,
    headers: new Map([
      ["Content-Type", "application/json"],
      ["Location", "/v1/books/7%2F%C3%A9"],
    ]),
  });
});

test("repeats the version in the header ETag", () => {
  const endpoint = endpointOf((route) =>
    route
      .get("/v1/books/{bookId}", bookQueries.getBook, new BooksInMemory())
      .etag("version"),
  );
  const { headers } = answerWith(EMMA, "/v1/books/7", endpoint);

  assert.equal(headers.get("ETag"), '"3"');
});

test("never shows a field that the view does not describe", () => {
  const withSecret = { ...EMMA, password: "secret" };
  const list = { items: [withSecret], nextCursor: null, count: 1 };

  assert.equal(
    answerWith(withSecret, "/v1/books", addBook).content,
    EMMA_IN_JSON,
  );
  assert.equal(
    answerWith(list, "/v1/books", listBooks).content,
    `{"items":[${EMMA_IN_JSON}],"nextCursor":null}`,
  );
});

for (const [given, endpoint, sentence] of [
  [
    undefined,
    addBook,
    "POST /v1/books: the action did not give back its view.",
  ],
  [null, addBook, "POST /v1/books: the action did not give back its view."],
  [
    { ...EMMA, version: 0 },
    addBook,
    'POST /v1/books: the view has a wrong "version".',
  ],
  [[EMMA], listBooks, "GET /v1/books: the read did not give back a page."],
  [
    { items: [EMMA, { id: "7" }], nextCursor: null },
    listBooks,
    'GET /v1/books: the view has a wrong "title".',
  ],
] as const) {
  test(`fails at ${sentence}`, () => {
    assert.throws(() => answerWith(given, "/v1/books", endpoint), {
      message: sentence,
    });
  });
}

class Weight extends ValueObject({ grams: decimal() }) {}

class Opening extends ValueObject({ at: time() }) {}

class Period extends ValueObject({ from: Opening, hours: integer() }) {}

const HALF = new Decimal("0.50");
const FROM = new Opening({
  at: Temporal.Instant.from("2027-01-05T09:00:00.123999Z"),
});

for (const [name, type, value, written] of [
  ["a number with decimals", decimal(), HALF, '"0.5"'],
  ["a time", Opening, FROM, '"2027-01-05T09:00:00.123Z"'],
  ["a value with one field", Weight, new Weight({ grams: HALF }), '"0.5"'],
  [
    "a value with two fields",
    Period,
    new Period({ from: FROM, hours: 2 }),
    '{"from":"2027-01-05T09:00:00.123Z","hours":2}',
  ],
  ["a list", list(decimal()), [HALF], '["0.5"]'],
  ["a missing value", optional(text()), null, "null"],
  ["a view", view({ rate: decimal() }), { rate: HALF }, '{"rate":"0.5"}'],
] as const) {
  test(`writes ${name}`, () => {
    const shelf = queries({ getShelf: read(view({ shown: type })) });
    const endpoint = endpointOf((route) =>
      route.get("/v1/shelf", shelf.getShelf, {
        getShelf: (): never => assert.fail(),
      }),
    );

    assert.equal(
      answerWith({ shown: value }, "/v1/shelf", endpoint).content,
      `{"shown":${written}}`,
    );
  });
}
