import { input } from "@orbelhq/node-framework";
import { text, type ValueOf } from "@orbelhq/node-framework/domain";

export const remarkInput = input({ text: text() });
export type Remark = ValueOf<typeof remarkInput>;
