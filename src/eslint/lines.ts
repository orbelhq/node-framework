import type { ESLint, Rule } from 'eslint';

import { storageRule } from './storage.ts';

const routeFunction = ':function[returnType.typeAnnotation.typeName.name="RouteList"]';
const routeList = 'ArrayExpression:not(:has(:function))';
// The list that the function itself gives, not one of a block or of a value inside it.
const givenList = `:matches(${routeFunction} > BlockStatement > ReturnStatement, ${routeFunction}) > ${routeList}`;

function linesOf({ loc }: Rule.Node): number {
  return loc ? loc.end.line - loc.start.line + 1 : 0;
}

/**
 * Refuses a function with more lines than `max`, as `max-lines-per-function` of ESLint does. A list of routes declares
 * and decides nothing: when a function typed `RouteList` returns one, its lines do not count, unless a function is
 * written in it.
 */
const functionLines: Rule.RuleModule = {
  meta: {
    type: 'suggestion',
    schema: [{ type: 'object', properties: { max: { type: 'integer' } }, additionalProperties: false }],
    messages: { long: 'This function has {{lines}} lines, the most is {{max}} (AGENTS.md, Limits).' },
  },
  create(context) {
    const [{ max }] = context.options as [{ readonly max: number }];
    const declared = new Map<unknown, number>();

    return {
      [givenList](list: Rule.Node) {
        const owner = context.sourceCode.getAncestors(list).findLast(({ type }) => type.includes('Function'));

        // Its brackets are lines of the function.
        declared.set(owner, Math.max(0, linesOf(list) - 2));
      },
      ':function:exit'(node: Rule.Node) {
        const lines = linesOf(node) - (declared.get(node) ?? 0);

        if (lines > max) {
          context.report({ node, messageId: 'long', data: { lines: String(lines), max: String(max) } });
        }
      },
    };
  },
};

/** The rules that ESLint does not have, under the name `orbel`. */
export const orbelRules: Record<string, ESLint.Plugin> = {
  orbel: { rules: { 'max-lines-per-function': functionLines, storage: storageRule } },
};
