import {
  FIELDS,
  type Field,
  type Fields,
  type FieldType,
  holdsFields,
  isClass,
  isDescribed,
  type ValuesOf,
  WrongFieldValue,
  wrongFieldIn,
} from "../domain/field-type.ts";

/** A view, whatever it shows. */
export interface AnyView extends Field<object> {
  readonly fields: Fields;
}

export interface View<Shape extends Fields> extends Field<ValuesOf<Shape>> {
  readonly fields: Shape;
  /** Each field takes the one with the same name, such as in an aggregate. */
  readonly of: (source: ValuesOf<Shape>) => ValuesOf<Shape>;
}

/** What an action or a read shows, and nothing else of what it found. */
export function view<const Shape extends Fields>(fields: Shape): View<Shape> {
  refuseEntitiesIn(fields);
  const accepts = (value: unknown): value is ValuesOf<Shape> =>
    holdsFields(fields, value);

  return {
    form: { kind: "object", fields },
    fields,
    accepts,
    of: (source): ValuesOf<Shape> => {
      const shown = shownFields(fields, source);

      if (!accepts(shown)) {
        throw new WrongFieldValue(wrongFieldIn(fields, shown) ?? "");
      }

      return shown;
    },
  };
}

export function shownFields(fields: Fields, source: object): object {
  const shown = Object.entries(fields).map(([name, type]) => [
    name,
    shownValue(type, Reflect.get(source, name)),
  ]);

  return Object.freeze(Object.fromEntries(shown));
}

/** An entity inside of another one is shown by its own view. */
function shownValue(type: FieldType, value: unknown): unknown {
  if (isClass(type) || typeof value !== "object" || value === null) {
    return value;
  }

  const { form } = type;

  if ("type" in form) {
    return shownValue(form.type, value);
  }

  if (form.kind === "list" && Array.isArray(value)) {
    return Object.freeze(value.map((item) => shownValue(form.item, item)));
  }

  return form.kind === "object" ? shownFields(form.fields, value) : value;
}

/** A mistake of the project, found at the start. */
export class WrongView extends Error {}

function refuseEntitiesIn(fields: Fields): void {
  for (const [name, type] of Object.entries(fields)) {
    refuseEntity(name, type);
  }
}

/** Its fields are for the business, and a caller must not receive them all. */
function refuseEntity(name: string, type: FieldType): void {
  if (isClass(type)) {
    refuseEntitiesIn(fieldsOfValue(name, type));

    return;
  }

  const { form } = type;

  if ("type" in form) {
    refuseEntity(name, form.type);
  } else if (form.kind === "list") {
    refuseEntity(name, form.item);
  } else if (form.kind === "object") {
    refuseEntitiesIn(form.fields);
  }
}

function fieldsOfValue(name: string, type: FieldType): Fields {
  if (!isDescribed(type)) {
    throw new WrongView(
      `The view shows "${name}", which is an entity. Show it with its own view({…}).`,
    );
  }

  return type[FIELDS];
}
