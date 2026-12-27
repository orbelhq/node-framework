import ts from 'typescript';

import { Disguise, type StoreOf } from './disguise.ts';
import type { Files, Role } from './roles.ts';
import { fileOf } from './stores.ts';
import { argumentsOf, type Call, isAccess, isReceived, isStartOf, isTakenApart, nameOf, receiverOf } from './syntax.ts';

// `app.database.replica` gives the same database, for the reads.
const same = 'replica';
// The code of the framework, and the files that open the tables: they take the storage as they want.
const open: readonly Role[] = ['infrastructure', 'outside', 'service'];

/** Follows a value that opens the tables, from the code that gets it to the one that it is made for. */
export class Handover {
  readonly #checker: ts.TypeChecker;
  readonly #files: Files;
  readonly #storeOf: StoreOf;
  readonly #disguise: Disguise;

  constructor(checker: ts.TypeChecker, files: Files, storeOf: StoreOf) {
    this.#checker = checker;
    this.#files = files;
    this.#storeOf = storeOf;
    this.#disguise = new Disguise(checker, files, storeOf);
  }

  /** Whether the code uses the storage itself, or hides it under another type, in place of handing it over. */
  isBroken(node: ts.Node): boolean {
    const type = this.#checker.getTypeAtLocation(node);

    if (isStartOf(node)) {
      return this.#storeOf(type) !== undefined && !isSame(node.parent);
    }

    return isReceived(node) ? this.#isTakenOut(node) : this.#isHidden(node, type);
  }

  // `const { page } = app.database`: the type of the method alone does not say what it opens.
  #isTakenOut({ parent }: ts.Node): boolean {
    return (
      ts.isBindingElement(parent) &&
      (parent.propertyName ?? parent.name).getText() !== same &&
      this.#storeOf(this.#checker.getTypeAtLocation(parent.parent)) !== undefined
    );
  }

  #isHidden(node: ts.Node, type: ts.Type): boolean {
    const shown = this.#shownAs(node);
    const isShown = shown !== undefined && this.#disguise.hides(type, shown);
    const receiver = receiverOf(node);

    if (receiver === undefined) {
      return isShown;
    }

    return !open.includes(this.#roleOf(receiver)) && (isShown || this.#isHiddenIn(receiver, node));
  }

  // The types of a call say what a type parameter became: only the function says what it takes.
  #isHiddenIn(call: Call, node: ts.Node): boolean {
    const given = argumentsOf(call).findIndex((argument) => argument.pos <= node.pos && node.end <= argument.end);
    const argument = argumentsOf(call)[given];
    const parameter = this.#checker.getResolvedSignature(call)?.declaration?.parameters[given];

    return (
      argument !== undefined &&
      isSingle(parameter) &&
      this.#disguise.hides(this.#checker.getTypeAtLocation(argument), this.#checker.getTypeAtLocation(parameter))
    );
  }

  #roleOf(call: Call): Role {
    const declared = this.#checker.getResolvedSignature(call)?.declaration;
    const file =
      declared?.getSourceFile().fileName ?? fileOf(this.#checker.getTypeAtLocation(call.expression).getSymbol());

    return file === undefined ? 'outside' : this.#files.roleOf(file);
  }

  /** The type that the place of a value gives it, `undefined` when it keeps its own. */
  #shownAs(node: ts.Node): ts.Type | undefined {
    const { parent } = node;

    if (ts.isAsExpression(parent)) {
      return this.#checker.getTypeAtLocation(parent);
    }

    return ts.isShorthandPropertyAssignment(parent) ? this.#memberOf(parent) : this.#contextOf(node);
  }

  #contextOf(node: ts.Node): ts.Type | undefined {
    return isTakenApart(node) ? undefined : this.#checker.getContextualType(node as ts.Expression);
  }

  #memberOf({ parent, name }: ts.ShorthandPropertyAssignment): ts.Type | undefined {
    const member = this.#checker.getContextualType(parent)?.getProperty(name.text);

    return member && this.#checker.getTypeOfSymbol(member);
  }
}

/** Whether a function declares one name for one argument, and no list of them. */
function isSingle(parameter: ts.Node | undefined): parameter is ts.ParameterDeclaration {
  return parameter !== undefined && ts.isParameter(parameter) && parameter.dotDotDotToken === undefined;
}

function isSame(node: ts.Node): boolean {
  return isAccess(node) && nameOf(node).getText() === same;
}
