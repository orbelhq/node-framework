import ts from 'typescript';

import type { Files } from './roles.ts';
import { fileOf, type Store } from './stores.ts';

/** Says what a value of a type is to the tables. */
export type StoreOf = (type: ts.Type) => Store | undefined;

const tables: readonly (Store | undefined)[] = ['handle', 'open'];
// How far an object may hold the storage: `{ app }`, `{ app: { database } }`.
const depth = 3;

/** Finds the storage under another type, that would say nothing of it: `const rows: Reader = app.database`. */
export class Disguise {
  readonly #checker: ts.TypeChecker;
  readonly #files: Files;
  readonly #storeOf: StoreOf;

  constructor(checker: ts.TypeChecker, files: Files, storeOf: StoreOf) {
    this.#checker = checker;
    this.#files = files;
    this.#storeOf = storeOf;
  }

  /** Whether the type `shown` hides that the value of the type `real` opens the tables, or holds what does. */
  hides(real: ts.Type, shown: ts.Type): boolean {
    return this.#hides(real, shown, depth);
  }

  #hides(real: ts.Type, shown: ts.Type, left: number): boolean {
    if (real === shown || isAny(shown) || left === 0) {
      return false;
    }

    // One of them says it: `Database | undefined`.
    if (shown.isUnion()) {
      return shown.types.every((one) => this.#hides(real, one, left));
    }

    return this.#hidesWhole(real, shown, left);
  }

  #hidesWhole(real: ts.Type, shown: ts.Type, left: number): boolean {
    const store = this.#storeOf(real);

    return store === undefined ? this.#hidesPart(real, shown, left - 1) : !this.#says(shown, store);
  }

  #says(shown: ts.Type, store: Store): boolean {
    const said = this.#storeOf(shown);
    const file = fileOf(shown.getSymbol());

    // A port that answers at once is one too, for an adapter.
    return tables.includes(store)
      ? said === store
      : said !== undefined || (file !== undefined && this.#files.roleOf(file) === 'domain');
  }

  #hidesPart(real: ts.Type, shown: ts.Type, left: number): boolean {
    const limit = this.#checker.getNonNullableType(this.#checker.getBaseConstraintOfType(shown) ?? shown);
    const pairs = this.#pairsOf(this.#checker.getNonNullableType(real), limit);

    // `unknown`, `object` and `{}` say nothing of what they hold.
    return pairs === undefined
      ? this.#holds(real, depth)
      : pairs.some(([part, seenAs]) => this.#hides(part, seenAs, left));
  }

  /** The parts that two types share, `undefined` when the second one names none. */
  #pairsOf(real: ts.Type, shown: ts.Type): readonly (readonly [ts.Type, ts.Type])[] | undefined {
    const [ofReal, ofShown] = [this.#argumentsOf(real), this.#argumentsOf(shown)];

    if (ofReal.length > 0 && real.getSymbol() === shown.getSymbol()) {
      return zip(ofReal, ofShown);
    }

    const members = shown.getProperties().flatMap((member) => this.#pairOf(real, member));
    const answers = zip(answersOf(real), answersOf(shown));

    return members.length + answers.length === 0 ? undefined : [...members, ...answers];
  }

  #pairOf(real: ts.Type, member: ts.Symbol): readonly (readonly [ts.Type, ts.Type])[] {
    const own = real.getProperty(member.name);

    return own === undefined ? [] : [[this.#checker.getTypeOfSymbol(own), this.#checker.getTypeOfSymbol(member)]];
  }

  #argumentsOf(type: ts.Type): readonly ts.Type[] {
    return 'target' in type ? this.#checker.getTypeArguments(type as ts.TypeReference) : [];
  }

  #holds(type: ts.Type, left: number): boolean {
    const members = left > 0 ? type.getProperties().map((member) => this.#checker.getTypeOfSymbol(member)) : [];

    return (
      this.#storeOf(type) !== undefined ||
      [...members, ...this.#argumentsOf(type)].some((part) => left > 0 && this.#holds(part, left - 1))
    );
  }
}

// ESLint already refuses to use what has the type `any`.
function isAny({ flags }: ts.Type): boolean {
  return (flags & ts.TypeFlags.Any) !== 0;
}

function answersOf(type: ts.Type): readonly ts.Type[] {
  return type.getCallSignatures().map((signature) => signature.getReturnType());
}

function zip(real: readonly ts.Type[], shown: readonly ts.Type[]): readonly (readonly [ts.Type, ts.Type])[] {
  return real.flatMap((type, index) => {
    const other = shown[index];

    return other === undefined ? [] : [[type, other] as const];
  });
}
