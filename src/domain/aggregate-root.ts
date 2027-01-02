import { type Fields, type ValuesOf, valuesOf } from "./field-type.ts";

interface DomainEvent {
  readonly type: string;
}

type AggregateRootClass<Shape extends Fields> = abstract new <
  Event extends DomainEvent = never,
>(
  values: ValuesOf<Shape>,
) => Root<Shape, Event> & ValuesOf<Shape>;

/** What is loaded, changed and stored as one, such as an order with its lines. */
export function AggregateRoot<const Shape extends Fields>(
  fields: Shape,
): AggregateRootClass<Shape>;
export function AggregateRoot(fields: Fields): object {
  abstract class Aggregate extends Root<Fields, DomainEvent> {
    constructor(values: object) {
      super(fields, values);
    }
  }

  for (const name of Object.keys(fields)) {
    Root.defineField(name, Aggregate.prototype);
  }

  return Aggregate;
}

abstract class Root<Shape extends Fields, Event extends DomainEvent> {
  readonly #events: Event[] = [];
  readonly #fields: Fields;
  #values: object;

  constructor(fields: Fields, values: object) {
    this.#fields = fields;
    this.#values = valuesOf(fields, values);
  }

  /** Nobody can write a field from outside, even without TypeScript. */
  static defineField(name: string, prototype: Root<Fields, DomainEvent>): void {
    if (name in prototype) {
      throw new ReservedName(name);
    }

    Object.defineProperty(prototype, name, {
      get(this: Root<Fields, DomainEvent>): unknown {
        return Reflect.get(this.#values, name);
      },
    });
  }

  protected change(values: Partial<ValuesOf<Shape>>): void {
    this.#values = valuesOf(this.#fields, { ...this.#values, ...values });
  }

  protected record(event: Event): void {
    this.#events.push(event);
  }

  recordedEvents(): readonly Event[] {
    return [...this.#events];
  }
}

class ReservedName extends TypeError {
  constructor(name: string) {
    super(`An aggregate cannot have a field "${name}": the core uses it.`);
  }
}
