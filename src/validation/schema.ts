import {
  MAX_PAGE,
  pageFields,
  pageRequest,
} from "../application/page-request.ts";
import {
  type DescribedType,
  FIELDS,
  type Fields,
  type FieldType,
  isClass,
} from "../domain/field-type.ts";
import { built, whole } from "./built-value.ts";
import {
  type BuildObject,
  ObjectReader,
  type ReceivedField,
  WrongInput,
} from "./object-reader.ts";
import { type SingleForm, singleReader } from "./single-value.ts";
import { fromText, listReader, type ReadValue } from "./value.ts";

/** How a route receives the fields of an action. */
interface Source {
  /** An address and a header only hold texts. */
  readonly isText?: boolean;
  readonly maxPage?: number;
  /** What the caller writes elsewhere than the rest, by field. */
  readonly elsewhere?: ReadonlyMap<string, string>;
}

/** Reads once, at the start, the fields that the project describes. */
export class Schema {
  readonly #isText: boolean;
  readonly #maxPage: number;
  readonly #elsewhere: ReadonlyMap<string, string> | undefined;

  constructor({ isText = false, maxPage = MAX_PAGE, elsewhere }: Source = {}) {
    this.#isText = isText;
    this.#maxPage = maxPage;
    this.#elsewhere = elsewhere;
  }

  /** What `input({…})` describes, or a page alone. */
  input(type: FieldType): ObjectReader {
    if (type === pageRequest) {
      return this.#page();
    }

    if (isClass(type) || type.form.kind !== "object") {
      throw new WrongInput(
        "The input of an action is written with input({…}).",
      );
    }

    return this.#object(type.form.fields, this.#elsewhere);
  }

  /** @param name what the error says when nobody can send such a value */
  value(type: FieldType, name: string): ReadValue {
    if (isClass(type)) {
      return this.#classOfValues(type, name);
    }

    if (type === pageRequest) {
      throw new WrongInput(`${name} is a page. Write pageRequest alone.`);
    }

    const { form } = type;

    if ("type" in form) {
      return this.value(form.type, name);
    }

    if (form.kind === "list") {
      this.#refuseSeveralValues(name);

      return listReader(this.value(form.item, name), form);
    }

    if (form.kind === "object") {
      this.#refuseSeveralValues(name);

      return this.#object(form.fields).read;
    }

    return this.#single(form);
  }

  #page(): ObjectReader {
    return this.#object(pageFields(this.#maxPage));
  }

  #object(
    fields: Fields,
    elsewhere?: ReadonlyMap<string, string>,
    build?: BuildObject,
  ): ObjectReader {
    const all = Object.entries(fields);
    const pages = all.filter(([, type]) => type === pageRequest);
    const others = all.filter(([, type]) => type !== pageRequest);

    return new ObjectReader(
      others.map(([property, type]) =>
        this.#field(type, property, elsewhere?.get(property)),
      ),
      new Map(pages.map(([property]) => [property, this.#page()])),
      build,
    );
  }

  #field(type: FieldType, property: string, elsewhere?: string): ReceivedField {
    const source =
      elsewhere === undefined ? this : new Schema({ isText: true });

    return {
      name: elsewhere ?? property,
      property,
      read: source.value(type, property),
      ...absenceOf(type),
    };
  }

  #classOfValues(type: FieldType, name: string): ReadValue {
    if (!isDescribed(type)) {
      throw new WrongInput(
        `${name} cannot be received. Write a field such as text(), or a class of values.`,
      );
    }

    const build: BuildObject = (values, path) =>
      built(() => Reflect.construct(type, [values]), path);
    const [only, ...others] = Object.entries(type[FIELDS]);

    if (only === undefined || others.length > 0) {
      this.#refuseSeveralValues(name);

      return this.#object(type[FIELDS], undefined, build).read;
    }

    const [property, field] = only;

    return whole(this.value(field, name), (value, path) =>
      build({ [property]: value }, path),
    );
  }

  #single(form: SingleForm): ReadValue {
    const read = singleReader(form);
    const isWrittenAsText =
      this.#isText && (form.kind === "integer" || form.kind === "boolean");

    return isWrittenAsText ? fromText(read) : read;
  }

  #refuseSeveralValues(name: string): void {
    if (this.#isText) {
      throw new WrongInput(
        `${name} has several values. Only a JSON body holds them.`,
      );
    }
  }
}

function isDescribed(
  type: FieldType,
): type is FieldType & DescribedType & (abstract new () => unknown) {
  return isClass(type) && FIELDS in type;
}

function absenceOf(
  type: FieldType,
): Pick<ReceivedField, "isRequired" | "whenMissing"> {
  if (isClass(type) || !("type" in type.form)) {
    return { isRequired: true, whenMissing: undefined };
  }

  return type.form.kind === "optional"
    ? { isRequired: false, whenMissing: type.form.whenMissing }
    : absenceOf(type.form.type);
}
