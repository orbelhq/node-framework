import type { Rule } from 'eslint';
import type ts from 'typescript';

import { Files } from './roles.ts';
import { type Place, Uses } from './uses.ts';

const withoutStorage =
  'This file holds nothing of the storage, whatever its name: it calls the service, or a use case.';
const handedOver = 'Hand the storage to a service or to an adapter, which opens the tables and writes the queries.';
const keptIn = 'The tables of a domain stay in it: another one calls its service, which gives what it read.';

const messages: Readonly<Record<Place, string>> = {
  beside: handedOver,
  entry: handedOver,
  interfaces: withoutStorage,
  rules: 'This layer holds nothing of the storage, whatever its name: it calls a port of the domain.',
  service: keptIn,
  storage: keptIn,
};

/** What the parser of `typescript-eslint` gives to a rule that reads the types. */
interface Typed {
  readonly program: ts.Program;
  readonly esTreeNodeToTSNodeMap: { readonly get: (program: unknown) => ts.SourceFile };
}

/**
 * Refuses the storage out of its layer, by the types: a variable, a function, another file or another type than that of
 * `app.storage` hides nothing.
 */
export const storageRule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: { root: { type: 'string' }, place: { enum: Object.keys(messages) } },
        required: ['root', 'place'],
        additionalProperties: false,
      },
    ],
    messages: { ...messages },
  },
  create(context) {
    const { options, sourceCode } = context;
    const [{ root, place }] = options as [{ readonly root: string; readonly place: Place }];

    return {
      Program(program) {
        const { program: types, esTreeNodeToTSNodeMap: nodes } = sourceCode.parserServices as Typed;
        const uses = new Uses(types.getTypeChecker(), new Files(root));

        for (const node of uses.in(nodes.get(program), place)) {
          context.report({
            loc: { start: sourceCode.getLocFromIndex(node.getStart()), end: sourceCode.getLocFromIndex(node.end) },
            messageId: place,
          });
        }
      },
    };
  },
};
