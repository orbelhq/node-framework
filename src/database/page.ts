/** The page a client asks for, from 1, and how many rows it holds. */
export interface PageRequest {
  readonly number: number;
  readonly size: number;
}

/** The position of a page in its list, answered beside its rows. */
export interface PageMeta {
  readonly page: number;
  readonly per_page: number;
  readonly total: number;
  readonly last_page: number;
}

/** One page of a list, and where it stands in it. */
export class Page<T> {
  readonly rows: readonly T[];
  readonly meta: PageMeta;

  constructor(rows: readonly T[], meta: PageMeta) {
    this.rows = rows;
    this.meta = meta;
  }

  /** The same page with each row converted, such as a model into its response. */
  map<U>(convert: (row: T) => U): Page<U> {
    return new Page(
      this.rows.map((row) => convert(row)),
      this.meta,
    );
  }
}

/** The position of the page asked in a list of that many rows. An empty list has one page, empty. */
export function pageMeta({ number, size }: PageRequest, total: number): PageMeta {
  return { page: number, per_page: size, total, last_page: Math.max(1, Math.ceil(total / size)) };
}
