import ts from 'typescript';

import type { Handover } from './handover.ts';
import type { Files } from './roles.ts';
import { fileOf, type Stores } from './stores.ts';
import { isAccess, keptIn, nameOf, valuesIn } from './syntax.ts';

/** What `Leads` asks of each value that it reads. */
export interface Reader {
  readonly files: Files;
  readonly stores: Stores;
  readonly handover: Handover;
}

/** What the code of a symbol does: whether it opens the tables, and the symbols that it uses. */
interface Reach {
  readonly opens: boolean;
  readonly uses: readonly ts.Symbol[];
}

/** Follows the code of a project from file to file, until the tables. */
export class Leads {
  readonly #checker: ts.TypeChecker;
  readonly #reader: Reader;
  readonly #reaches = new Map<ts.Symbol, Reach>();
  readonly #known = new Map<ts.Symbol, boolean>();

  constructor(checker: ts.TypeChecker, reader: Reader) {
    this.#checker = checker;
    this.#reader = reader;
  }

  /** The symbols that a value names: its own, wherever another file exports it again, and the one of its type. */
  symbolsOf(node: ts.Node): readonly ts.Symbol[] {
    const type = this.#checker.getTypeAtLocation(node).getSymbol();

    return [this.symbolOf(node), type].filter((symbol) => symbol !== undefined);
  }

  /** The symbol of a name or of the member that an access reads, where it is declared. */
  symbolOf(node: ts.Node): ts.Symbol | undefined {
    const symbol = this.#checker.getSymbolAtLocation(isAccess(node) ? nameOf(node) : node);

    return symbol && this.resolved(symbol);
  }

  /** The symbol that an import or an export names. */
  resolved(symbol: ts.Symbol): ts.Symbol {
    return (symbol.flags & ts.SymbolFlags.Alias) === 0 ? symbol : this.#checker.getAliasedSymbol(symbol);
  }

  /** Whether the code of the symbol reads or writes the tables, by itself or by what it uses. */
  isLead(symbol: ts.Symbol): boolean {
    const known = this.#known.get(symbol) ?? this.#follow(symbol);

    this.#known.set(symbol, known);

    return known;
  }

  // Each symbol is followed once, so two functions that call each other end.
  #follow(symbol: ts.Symbol): boolean {
    const followed = new Set([symbol]);

    for (const next of followed) {
      const { opens, uses } = this.#reachOf(next);

      if (opens) {
        return true;
      }

      uses.forEach((used) => followed.add(used));
    }

    return false;
  }

  #reachOf(symbol: ts.Symbol): Reach {
    const known = this.#reaches.get(symbol) ?? this.#read(symbol);

    this.#reaches.set(symbol, known);

    return known;
  }

  #read(symbol: ts.Symbol): Reach {
    // The other roles are checked by themselves: a service answers without its tables.
    const values = this.#isFree(symbol) ? (symbol.declarations ?? []).flatMap(keptIn).flatMap(valuesIn) : [];

    return {
      opens: values.some((value) => this.#isOpened(value)),
      uses: values.flatMap((value) => this.symbolsOf(value)),
    };
  }

  #isOpened(value: ts.Node): boolean {
    const store = this.#reader.stores.of(this.#checker.getTypeAtLocation(value));

    return store === 'open' || this.#reader.handover.isBroken(value);
  }

  #isFree(symbol: ts.Symbol): boolean {
    const file = fileOf(symbol);

    return file !== undefined && ['free', 'infrastructure'].includes(this.#reader.files.roleOf(file));
  }
}
