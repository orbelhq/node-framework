import ts from 'typescript';

/** What a name is read from: `app.database` and `app['database']` are the same. */
export type Access = ts.ElementAccessExpression | ts.PropertyAccessExpression;

/** What runs a function or builds an object, with the values that it hands over. */
export type Call = ts.CallExpression | ts.NewExpression;

export function isAccess(node: ts.Node): node is Access {
  return ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node);
}

export function isCall(node: ts.Node): node is Call {
  return ts.isCallExpression(node) || ts.isNewExpression(node);
}

/** What a call hands over, nothing for `new Users`. */
export function argumentsOf(call: Call): readonly ts.Expression[] {
  return call.arguments ?? [];
}

/** Whether an access or a call starts from this value: `database.queries`, `find()`. */
export function isStartOf(node: ts.Node): boolean {
  return (isAccess(node.parent) || isCall(node.parent)) && node.parent.expression === node;
}

// What leaves nothing in the code that runs, or only names what another file declares.
const erased = new Set([
  ts.SyntaxKind.InterfaceDeclaration,
  ts.SyntaxKind.ImportDeclaration,
  ts.SyntaxKind.ExportDeclaration,
]);

const receivers = new Set([ts.SyntaxKind.Parameter, ts.SyntaxKind.VariableDeclaration]);

/** Whether a node is the name that its parent declares, or the one of a member. */
function isNameOf(parent: ts.Node, node: ts.Node): boolean {
  return 'name' in parent && parent.name === node;
}

/** A name that takes a value which no code of the file writes: a parameter, or a part of another value. */
export function isReceived(node: ts.Node): boolean {
  const { parent } = node;
  const isWritten = 'initializer' in parent && parent.initializer !== undefined;

  return isNameOf(parent, node) && (ts.isBindingElement(parent) || (receivers.has(parent.kind) && !isWritten));
}

/** Whether a name reads a value here. The name of a declaration does not, nor the one of a member. */
export function isRead(node: ts.Node): node is ts.Identifier {
  const { parent } = node;
  // `{ database }` reads the value that it names.
  const isName = isNameOf(parent, node) && !ts.isShorthandPropertyAssignment(parent);
  const isRenamed = ts.isBindingElement(parent) && parent.propertyName === node;

  return ts.isIdentifier(node) && !isName && !isRenamed;
}

/** What an expression starts from, in turn: the object of an access, what is called, what is awaited. */
export function sourcesOf(node: ts.Node): readonly ts.Node[] {
  return isAccess(node) || isCall(node) || ts.isAwaitExpression(node) || ts.isParenthesizedExpression(node)
    ? [node.expression, ...sourcesOf(node.expression)]
    : [];
}

function childrenOf(node: ts.Node): readonly ts.Node[] {
  const children: ts.Node[] = [];

  node.forEachChild((child) => {
    children.push(child);
  });

  return children;
}

/** The functions and the classes of a declaration: what runs later, unlike the value of a constant. */
export function keptIn(node: ts.Node): readonly ts.Node[] {
  return ts.isFunctionLike(node) || ts.isClassLike(node) ? [node] : childrenOf(node).flatMap(keptIn);
}

/** What names the member that an access reads. */
export function nameOf(node: Access): ts.Expression | ts.MemberName {
  return ts.isPropertyAccessExpression(node) ? node.name : node.argumentExpression;
}

/** Whether the code gets a value here: it reads one, receives one, or asks for one. */
function isValue(node: ts.Node): boolean {
  return ts.isIdentifier(node) ? isReceived(node) || isRead(node) : sourcesOf(node).length > 0;
}

/** The values that a code gets, those of its types left out. */
export function valuesIn(node: ts.Node): readonly ts.Node[] {
  const inside = erased.has(node.kind) || ts.isTypeNode(node) ? [] : childrenOf(node).flatMap(valuesIn);

  return isValue(node) ? [...inside, node] : inside;
}

// What gives the value that it holds, or a list or an object of it.
const wrappers = new Set([
  ts.SyntaxKind.ParenthesizedExpression,
  ts.SyntaxKind.NonNullExpression,
  ts.SyntaxKind.SatisfiesExpression,
  ts.SyntaxKind.ConditionalExpression,
  ts.SyntaxKind.BinaryExpression,
  ts.SyntaxKind.SpreadElement,
  ts.SyntaxKind.SpreadAssignment,
  ts.SyntaxKind.ArrayLiteralExpression,
  ts.SyntaxKind.ObjectLiteralExpression,
  ts.SyntaxKind.PropertyAssignment,
  ts.SyntaxKind.ShorthandPropertyAssignment,
]);

/** The list or the object that holds a value, the largest one, or the value itself. */
function wholeOf(node: ts.Node): ts.Node {
  return wrappers.has(node.parent.kind) ? wholeOf(node.parent) : node;
}

/** The call that a value is given to, inside of a list or of an object too. */
export function receiverOf(node: ts.Node): Call | undefined {
  const given = wholeOf(node);

  return isCall(given.parent) && given.parent.expression !== given ? given.parent : undefined;
}

/** Whether names take a value apart, `const { database } = app`: they are followed by themselves. */
export function isTakenApart(node: ts.Node): boolean {
  const { parent } = wholeOf(node);

  return ts.isVariableDeclaration(parent) && !ts.isIdentifier(parent.name) && parent.type === undefined;
}
