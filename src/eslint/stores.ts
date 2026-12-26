import { dirname, join, sep } from 'node:path';

import ts from 'typescript';

import type { Files } from './roles.ts';

/**
 * What a value is to the tables: `open` reads or writes them, `handle` opens them, as `app.storage`, `adapter` does it
 * for a port of the domain, and `port` is what the domain knows of it.
 */
export type Store = 'adapter' | 'handle' | 'open' | 'port';

// The types of the core are beside this file, in the package as in its sources.
const core = dirname(import.meta.dirname);
const coreFolders = ['data', 'database'].map((folder) => join(core, folder) + sep);
const coreStores = new Map<string, Store>([
  ['Storage', 'handle'],
  ['Database', 'handle'],
  ['Replica', 'handle'],
  ['Source', 'handle'],
  ['Table', 'open'],
  ['Connection', 'open'],
]);

const drivers = 'kysely|pg|mysql2|mariadb|postgres|better-sqlite3|sqlite3';
const orms = 'drizzle-orm|typeorm|sequelize|objection|@(prisma|sequelize|mikro-orm)/[^/]+';
// The last folder of packages names the one of the file: those of pnpm are inside each other.
const packages = new RegExp(`/node_modules/(@types/)?(${drivers}|${orms}|\\.prisma/client)/(?!.*/node_modules/)`);
const builtIn = '/@types/node/sqlite.d.ts';

/** The file that declares a symbol. */
export function fileOf(symbol: ts.Symbol | undefined): string | undefined {
  return symbol?.declarations?.[0]?.getSourceFile().fileName;
}

function isOfDriver(file: string): boolean {
  return packages.test(file) || file.endsWith(builtIn);
}

const abstracts = new Set([ts.SyntaxKind.InterfaceDeclaration, ts.SyntaxKind.TypeLiteral, ts.SyntaxKind.FunctionType]);

/** Whether a declaration only says what another code does: a type, or an abstract class. */
function isAbstract(declaration: ts.Declaration): boolean {
  return (
    abstracts.has(declaration.kind) || (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Abstract) !== 0
  );
}

/** What the values of a project are to its tables, by their types: a name or a variable changes nothing. */
export class Stores {
  readonly #checker: ts.TypeChecker;
  readonly #files: Files;

  constructor(checker: ts.TypeChecker, files: Files) {
    this.#checker = checker;
    this.#files = files;
  }

  /** What a value of this type is to the tables, `undefined` for nothing. */
  of(type: ts.Type): Store | undefined {
    const stores = this.#partsOf(type).map((part) => this.#named(part));

    return stores.find((store) => store === 'open') ?? stores.find((store) => store !== undefined);
  }

  /** What a value of this type is, when it is the storage itself, and no adapter nor port. */
  readonly givenOf = (type: ts.Type): Store | undefined => {
    const store = this.of(type);

    return store === 'handle' || store === 'open' ? store : undefined;
  };

  /** Whether what has this type gives the tables to who uses it: itself, by what it returns, or to a callback. */
  isGivenBy(type: ts.Type): boolean {
    const signatures = type.getCallSignatures();

    return (
      this.#opens(type) ||
      signatures.some((signature) => this.#opens(signature.getReturnType())) ||
      signatures.flatMap(({ parameters }) => parameters).some((parameter) => this.#isTakenBack(parameter))
    );
  }

  #isTakenBack(callback: ts.Symbol): boolean {
    const signatures = this.#partsOf(this.#checker.getTypeOfSymbol(callback)).flatMap((part) =>
      part.getCallSignatures(),
    );

    return signatures
      .flatMap(({ parameters }) => parameters)
      .some((parameter) => this.#opens(this.#checker.getTypeOfSymbol(parameter)));
  }

  #opens(type: ts.Type): boolean {
    return this.givenOf(this.#checker.getAwaitedType(type) ?? type) !== undefined;
  }

  /** The types that a value may have: those of a union, and the limit of a type parameter. */
  #partsOf(type: ts.Type): readonly ts.Type[] {
    const known = this.#checker.getBaseConstraintOfType(type) ?? type;

    return known.isUnionOrIntersection() ? known.types.flatMap((part) => this.#partsOf(part)) : [known];
  }

  #named(type: ts.Type): Store | undefined {
    const symbol = type.getSymbol();
    const file = fileOf(symbol);

    // A class is not one of its objects: what it builds is followed.
    if (symbol === undefined || file === undefined || type.getConstructSignatures().length > 0) {
      return undefined;
    }

    const role = this.#files.roleOf(file);

    return role === 'outside' ? storeOutside(symbol, file) : this.#inProject(type, role);
  }

  #inProject(type: ts.Type, role: string): Store | undefined {
    if (role === 'domain') {
      return this.#isPort(type) ? 'port' : undefined;
    }

    return role === 'infrastructure' && type.isClassOrInterface() ? 'adapter' : undefined;
  }

  // What the domain declares without its code, and waits for: an order has its code, or answers at once.
  #isPort(type: ts.Type): boolean {
    const called = [type, ...type.getProperties().map((property) => this.#checker.getTypeOfSymbol(property))];

    return (
      type.getSymbol()?.declarations?.some(isAbstract) === true &&
      called
        .flatMap((member) => member.getCallSignatures())
        .map((signature) => signature.getReturnType())
        .some((answer) => this.#checker.getAwaitedType(answer) !== answer)
    );
  }
}

function storeOutside(symbol: ts.Symbol, file: string): Store | undefined {
  // The rows that a query gives have a type of their own, without a name.
  if (isOfDriver(file) && !symbol.name.startsWith('__')) {
    return 'open';
  }

  return coreFolders.some((folder) => join(file).startsWith(folder)) ? coreStores.get(symbol.name) : undefined;
}
