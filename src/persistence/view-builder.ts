import type { AnyView, View } from "../application/view.ts";
import {
  type Fields,
  type ValuesOf,
  wrongFieldIn,
} from "../domain/field-type.ts";
import type { RowValues } from "./row.ts";
import type { Source } from "./source.ts";
import type { Statement } from "./statement.ts";
import { WrongStoredValue } from "./stored-field.ts";
import { StoredView } from "./stored-view.ts";

/** Builds the views of a project from the lines of its tables. */
export class ViewBuilder {
  readonly #source: Source;
  readonly #known = new WeakMap<AnyView, StoredView>();

  constructor(source: Source) {
    this.#source = source;
  }

  of(view: AnyView): StoredView {
    const known = this.#known.get(view) ?? new StoredView(view);
    this.#known.set(view, known);

    return known;
  }

  async read<Shape extends Fields>(
    view: View<Shape>,
    statement: Statement,
  ): Promise<readonly ValuesOf<Shape>[]> {
    return this.build(view, await this.#source.rows(statement));
  }

  async build<Shape extends Fields>(
    view: View<Shape>,
    rows: readonly RowValues[],
  ): Promise<readonly ValuesOf<Shape>[]> {
    const found = await this.of(view).read(rows, this.#source);

    return found.map((one) => {
      if (!view.accepts(one)) {
        throw new WrongStoredValue(
          `the field "${wrongFieldIn(view.fields, one)}" of its view`,
        );
      }

      return one;
    });
  }
}
