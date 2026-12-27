import ts from 'typescript';

import { Handover } from './handover.ts';
import { Leads } from './leads.ts';
import type { Files } from './roles.ts';
import { fileOf, type Store, Stores } from './stores.ts';
import { isAccess, isRead, isStartOf, sourcesOf, valuesIn } from './syntax.ts';

/**
 * What a file may do with the storage: `interfaces` holds nothing that leads to it, `rules` knows the ports of the
 * domain, `entry` hands it over, `beside` does it for a domain in layers and calls its adapters, `service` keeps it for
 * itself, and `storage` only leaves that of another domain alone.
 */
export type Place = 'beside' | 'entry' | 'interfaces' | 'rules' | 'service' | 'storage';

type Permit = 'calls' | 'hands';

const ports = { port: 'calls' } as const;
// What each place does with what it may hold, and nothing with the rest.
const permits: Readonly<Record<Place, Readonly<Partial<Record<Store, Permit>>>>> = {
  beside: { ...ports, handle: 'hands', adapter: 'calls' },
  entry: { handle: 'hands', adapter: 'hands', port: 'hands' },
  interfaces: {},
  rules: ports,
  service: {},
  storage: {},
};
const keeping: readonly Place[] = ['service', 'storage'];

/** Finds what a file does with the storage out of its layer, whatever the names and the files that hide it. */
export class Uses {
  readonly #checker: ts.TypeChecker;
  readonly #files: Files;
  readonly #stores: Stores;
  readonly #handover: Handover;
  readonly #leads: Leads;

  constructor(checker: ts.TypeChecker, files: Files) {
    this.#checker = checker;
    this.#files = files;
    this.#stores = new Stores(checker, files);
    this.#leads = new Leads(checker, {
      files,
      stores: this.#stores,
      handover: new Handover(checker, files, this.#stores.givenOf),
    });
    this.#handover = new Handover(checker, files, this.#storeOf);
  }

  /** The code of a file that its place refuses. An expression counts once, by what it starts from. */
  in(source: ts.SourceFile, place: Place): readonly ts.Node[] {
    const isRefused = keeping.includes(place) ? this.#isOfAnotherDomain.bind(this) : this.#isRefused.bind(this, place);
    const refused = new Set(source.statements.flatMap(valuesIn).filter((node) => isRefused(node)));
    const first = [...refused].filter((node) => !sourcesOf(node).some((start) => refused.has(start)));

    return place === 'service' ? [...first, ...this.#givenBy(source)] : first;
  }

  /** The exported names of a service that give its tables to those who call it. */
  #givenBy(source: ts.SourceFile): readonly ts.Node[] {
    const file = this.#checker.getSymbolAtLocation(source);
    const names = file === undefined ? [] : this.#checker.getExportsOfModule(file);

    return names
      .map((name) => this.#leads.resolved(name))
      .flatMap((name) => [name, ...this.#membersOf(name)])
      .filter((member) => this.#stores.isGivenBy(this.#checker.getTypeOfSymbol(member)))
      .flatMap(({ declarations = [] }) => declarations)
      .filter((declaration) => declaration.getSourceFile() === source);
  }

  #membersOf(name: ts.Symbol): readonly ts.Symbol[] {
    if ((name.flags & ts.SymbolFlags.Class) === 0) {
      return [];
    }

    const sides = [this.#checker.getDeclaredTypeOfSymbol(name), this.#checker.getTypeOfSymbol(name)];

    return sides.flatMap((side) => side.getProperties()).filter((member) => !isPrivate(member));
  }

  #isOfAnotherDomain(node: ts.Node): boolean {
    const own = this.#files.domainOf(node.getSourceFile().fileName);

    return this.#leads.symbolsOf(node).some((symbol) => {
      const domain = this.#files.domainOf(fileOf(symbol) ?? '');

      return domain !== undefined && domain !== own && this.#leads.isLead(symbol);
    });
  }

  // An adapter that opens no table, such as a clock, is no storage.
  readonly #storeOf = (type: ts.Type): Store | undefined => {
    const store = this.#stores.of(type);
    const symbol = type.getSymbol();

    return store === 'adapter' && symbol !== undefined && !this.#leads.isLead(symbol) ? undefined : store;
  };

  #isRefused(place: Place, node: ts.Node): boolean {
    const store = this.#storeOf(this.#checker.getTypeAtLocation(node));
    const permit = permitOf(place, store);

    if (permit === 'calls') {
      return false;
    }

    if (permit === undefined) {
      return !this.#isWritten(node);
    }

    return this.#handover.isBroken(node) || (!this.#isWritten(node) && this.#isLeading(node, place));
  }

  // The value of a name of this file is refused where the code writes it.
  #isWritten(node: ts.Node): boolean {
    const declared = isRead(node) ? this.#leads.symbolOf(node)?.declarations : undefined;

    return declared?.some((declaration) => declaration.getSourceFile() === node.getSourceFile()) === true;
  }

  /** Whether the value is a code of the project that reaches the tables, other than an adapter in what builds it. */
  #isLeading(node: ts.Node, place: Place): boolean {
    const found = this.#leads.symbolsOf(node).find((symbol) => this.#leads.isLead(symbol));
    const isAdapter = this.#files.roleOf(fileOf(found) ?? '') === 'infrastructure';

    if (!isAdapter || permits[place].adapter === undefined) {
      return found !== undefined;
    }

    return permits[place].adapter === 'hands' && !this.#isBuilding(node);
  }

  // `new SqlOrders(app.database)`, `SqlOrders.open(app.database)`: what comes out is an adapter, and no row.
  #isBuilding(node: ts.Node): boolean {
    const { parent } = node;
    const isStart = isStartOf(node);

    if (isStart && isAccess(parent)) {
      return true;
    }

    const type = this.#checker.getTypeAtLocation(isStart ? parent : node);

    return this.#stores.of(this.#checker.getAwaitedType(type) ?? type) !== undefined;
  }
}

// A value that is no storage may still hide it, or lead to it.
function permitOf(place: Place, store: Store | undefined): Permit | undefined {
  return store === undefined ? 'hands' : permits[place][store];
}

function isPrivate({ declarations = [] }: ts.Symbol): boolean {
  return declarations.some(
    (declaration) =>
      (ts.isClassElement(declaration) && declaration.name !== undefined && ts.isPrivateIdentifier(declaration.name)) ||
      (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Private) !== 0,
  );
}
