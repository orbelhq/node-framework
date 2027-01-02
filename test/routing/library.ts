import type { Caller } from "../../src/application/caller.ts";
import { type Page, page } from "../../src/application/page.ts";
import { pageRequest } from "../../src/application/page-request.ts";
import { type QueriesOf, queries, read } from "../../src/application/read.ts";
import { view } from "../../src/application/view.ts";
import {
  identifier,
  integer,
  optional,
  text,
  time,
  type ValueOf,
} from "../../src/domain/index.ts";
import type { Endpoint } from "../../src/routing/endpoint.ts";
import { checkEndpoint } from "../../src/routing/route-check.ts";
import { Router } from "../../src/routing/router.ts";
import { input } from "../../src/validation/input.ts";

export const ANN: Caller = {
  id: "ann",
  now: Temporal.Instant.from("2027-01-05T09:00:00Z"),
  address: "203.0.113.7",
};

export const bookId = identifier("BookId");
export type BookId = ValueOf<typeof bookId>;

export const chapterId = identifier("ChapterId");
export type ChapterId = ValueOf<typeof chapterId>;

export const bookView = view({
  id: bookId,
  title: text(1, 100),
  version: integer(1),
  addedAt: time(),
  shelf: optional(text()),
});
export type BookView = ValueOf<typeof bookView>;

const addBookInput = input({ title: text(1, 100), shelf: optional(text()) });

export class AddBook {
  readonly input = addBookInput;
  readonly view = bookView;

  async run(
    caller: Caller,
    { title, shelf }: ValueOf<typeof addBookInput>,
  ): Promise<BookView> {
    await Promise.resolve();

    return bookView.of({
      id: bookId.of("7"),
      title,
      version: 1,
      addedAt: caller.now,
      shelf,
    });
  }
}

/** It keeps what it received, so that a test reads it. */
class Recorder {
  readonly received: unknown[] = [];

  async record(...values: readonly unknown[]): Promise<void> {
    await Promise.resolve();
    this.received.push(...values);
  }
}

export class RemoveBook extends Recorder {
  readonly ids = [bookId] as const;

  run(_caller: Caller, id: BookId): Promise<void> {
    return this.record(id);
  }
}

export class CloseLibrary extends Recorder {
  run(caller: Caller): Promise<void> {
    return this.record(caller.id);
  }
}

export class RemoveChapter extends Recorder {
  readonly ids = [bookId, chapterId] as const;

  run(_caller: Caller, book: BookId, chapter: ChapterId): Promise<void> {
    return this.record(book, chapter);
  }
}

const markChapterInput = input({ chapterId, note: text(1, 20) });

export class MarkChapter extends Recorder {
  readonly ids = [bookId] as const;
  readonly input = markChapterInput;

  run(
    _caller: Caller,
    id: BookId,
    mark: ValueOf<typeof markChapterInput>,
  ): Promise<void> {
    return this.record(id, mark);
  }
}

const listBooksInput = input({
  page: pageRequest,
  shelf: optional(text(1, 20)),
});

export const bookQueries = queries({
  getBook: read(bookId, bookView),
  listBooks: read(listBooksInput, page(bookView)),
  listAll: read(pageRequest, page(bookView)),
});

type BookQueries = QueriesOf<typeof bookQueries>;

export class BooksInMemory implements BookQueries {
  readonly #books: readonly BookView[];

  constructor(books: readonly BookView[] = []) {
    this.#books = books;
  }

  async getBook(_caller: Caller, id: BookId): Promise<BookView> {
    await Promise.resolve();
    const [book] = this.#books;

    return bookView.of({
      id,
      title: "Emma",
      version: 3,
      addedAt: ANN.now,
      shelf: null,
      ...book,
    });
  }

  async listBooks(
    _caller: Caller,
    { page: asked, shelf }: ValueOf<typeof listBooksInput>,
  ): Promise<Page<BookView>> {
    await Promise.resolve();

    return {
      items: this.#books
        .filter((book) => shelf === null || book.shelf === shelf)
        .slice(0, asked.limit),
      nextCursor: null,
    };
  }

  listAll(
    caller: Caller,
    asked: ValueOf<typeof pageRequest>,
  ): Promise<Page<BookView>> {
    return this.listBooks(caller, { page: asked, shelf: null });
  }
}

export function endpointsOf(
  routes: (route: Router) => unknown,
): readonly Endpoint[] {
  const endpoints: Endpoint[] = [];
  routes(new Router(endpoints));

  return endpoints;
}

/** The first address of these routes. */
export function endpointOf(routes: (route: Router) => unknown): Endpoint {
  const [endpoint] = endpointsOf(routes);

  if (endpoint === undefined) {
    throw new TypeError("These routes have no address.");
  }

  return endpoint;
}

export type Routes = (route: Router) => unknown;

const ADDRESS_FIRST = /^(GET|POST) \//;

interface WrongStart {
  readonly name: string;
  readonly start: () => void;
  readonly isExpected: (error: Error) => boolean;
}

/** The refusal names the address, then what to correct. */
export function wrongRoutes(
  routes: Readonly<Record<string, readonly [correction: string, Routes]>>,
): readonly WrongStart[] {
  return Object.entries(routes).map(([name, [correction, route]]) => ({
    name,
    start: (): void => checkEndpoint(endpointOf(route)),
    isExpected: ({ message }: Error): boolean =>
      ADDRESS_FIRST.test(message) && message.includes(correction),
  }));
}
