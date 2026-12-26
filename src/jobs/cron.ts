/// <reference lib="esnext.temporal" />

const spans = {
  minute: [0, 59],
  hour: [0, 23],
  'day of the month': [1, 31],
  month: [1, 12],
  'day of the week': [0, 6],
} as const;

const longestText = 200;
const partForm = /^(?:\d{1,2}|(?:\*|\d{1,2}-\d{1,2})(?:\/(?!00?$)\d{1,2})?)$/;

// The longest wait of an expression that comes back: a 29 February on one day of the week, when a century has none.
const mostDays = 41 * 366;

type Span = readonly [number, number];
type Moments = readonly number[];
type Day = Temporal.PlainDate;
type Field = Readonly<{ values: ReadonlySet<number>; isAny: boolean }>;
type Fields = Readonly<Record<'minute' | 'hour' | 'day' | 'month' | 'weekday', Field>>;

/** The values of a part, such as `5`, `1-5` or `0-30/10`: none when it is not written so, or leaves the span. */
function valuesOf(part: string, span: Span): readonly number[] {
  if (!partForm.test(part)) {
    return [];
  }

  const [range, step] = `${part}/1`.split('/');
  const ends = range === '*' ? span : String(range).split('-').map(Number);
  const [first, last] = [Number(ends.at(0)), Number(ends.at(-1))];
  const isWithin = first >= span[0] && last <= span[1];

  return isWithin ? stepsBetween(first, last, Number(step)) : [];
}

function stepsBetween(first: number, last: number, step: number): readonly number[] {
  return Array.from({ length: Math.floor((last - first) / step) + 1 }, (_, index) => first + index * step);
}

function fieldOf(text: string, name: keyof typeof spans): Field {
  const span = spans[name];
  const parts = text.split(',').map((part) => valuesOf(part, span));

  if (parts.some(({ length }) => length === 0)) {
    const values = `*, or values from ${span.join(' to ')} such as 1, 1-5, */2 or 1,3`;

    throw new RangeError(`The ${name} of a cron is ${values}, and not ${JSON.stringify(text)}.`);
  }

  return { values: new Set(parts.flat()), isAny: text.startsWith('*') };
}

function fieldsOf(text: string): Fields {
  const texts = text.split(' ');

  if (texts.length !== 5 || text.length > longestText) {
    throw new RangeError(
      `The cron ${JSON.stringify(text)} is not five fields with a space between them, 200 characters at most.`,
    );
  }

  const read = (index: number, name: keyof typeof spans): Field => fieldOf(String(texts[index]), name);

  return {
    minute: read(0, 'minute'),
    hour: read(1, 'hour'),
    day: read(2, 'day of the month'),
    month: read(3, 'month'),
    weekday: read(4, 'day of the week'),
  };
}

// Of two fields that name days, one is enough: `0 0 1 * 1` is each first of the month and each Monday.
function dayRule({ day, month, weekday }: Omit<Fields, 'minute' | 'hour'>): (date: Day) => boolean {
  const isEnough = !day.isAny && !weekday.isAny;

  return (date) => {
    const matches = [day.values.has(date.day), weekday.values.has(date.dayOfWeek % 7)];

    return month.values.has(date.month) && (isEnough ? matches.includes(true) : !matches.includes(false));
  };
}

// An offset has no clocks that change: `Intl` takes one, and it begins with a sign.
function isZone(name: string): boolean {
  try {
    Intl.DateTimeFormat('en', { timeZone: name });

    return /^[A-Za-z]/.test(name);
  } catch {
    return false;
  }
}

/** The times of a cron expression in a time zone, in milliseconds since 1970. */
export class Cron {
  readonly #timeZone: string;
  readonly #minutes: ReadonlySet<number>;
  readonly #hours: ReadonlySet<number>;
  readonly #isOfDay: (day: Day) => boolean;
  readonly #hasAnyHour: boolean;

  /** Throws for an expression that is not written well or that never comes, and for an unknown time zone. */
  constructor(text: string, timeZone: string) {
    if (!isZone(timeZone)) {
      throw new RangeError(`The time zone ${JSON.stringify(timeZone)} is unknown: give a name such as Europe/Paris.`);
    }

    const { minute, hour, ...dayFields } = fieldsOf(text);

    this.#timeZone = timeZone;
    this.#minutes = minute.values;
    this.#hours = hour.values;
    this.#hasAnyHour = hour.isAny;
    this.#isOfDay = dayRule(dayFields);

    if (this.next(Date.now()) === undefined) {
      throw new RangeError(`The cron ${JSON.stringify(text)} never comes in the time zone ${timeZone}.`);
    }
  }

  /** The first time after this one. */
  next(time: number): number | undefined {
    return this.#search(time, 1, (moments) => moments.filter((moment) => moment > time).sort((a, b) => a - b)[0]);
  }

  /** The last time that is not after this one. */
  last(time: number): number | undefined {
    return this.#search(time, -1, (moments) => moments.filter((moment) => moment <= time).sort((a, b) => b - a)[0]);
  }

  // Day by day, as most expressions come every day: no list of the times is kept.
  #search(time: number, step: number, choose: (moments: Moments) => number | undefined): number | undefined {
    let day = Temporal.Instant.fromEpochMilliseconds(time).toZonedDateTimeISO(this.#timeZone).toPlainDate();

    for (let days = 0; days < mostDays; days++) {
      const found = this.#isOfDay(day) ? choose(this.#momentsOf(day)) : undefined;

      if (found !== undefined) {
        return found;
      }

      day = day.add({ days: step });
    }

    return undefined;
  }

  #momentsOf(day: Day): Moments {
    return [...this.#hours].flatMap((hour) =>
      [...this.#minutes].flatMap((minute) => this.#momentsAt(day.toPlainDateTime({ hour, minute }))),
    );
  }

  // The two readings of a local time are one, but when the clocks change: an hour then comes twice, or not at all.
  #momentsAt(local: Temporal.PlainDateTime): Moments {
    const first = local.toZonedDateTime(this.#timeZone, { disambiguation: 'earlier' });
    const second = local.toZonedDateTime(this.#timeZone, { disambiguation: 'later' });

    if (first.toPlainDateTime().equals(local)) {
      return this.#hasAnyHour ? [first.epochMilliseconds, second.epochMilliseconds] : [first.epochMilliseconds];
    }

    return this.#hasAnyHour ? [] : [Number(first.getTimeZoneTransition('next')?.epochMilliseconds)];
  }
}
