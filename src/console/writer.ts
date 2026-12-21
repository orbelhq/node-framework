import type { Output } from './command.ts';

/** Where a command writes: its result on one side, its error on the other. */
export interface Terminal {
  readonly print: (text: string) => void;
  readonly printError: (text: string) => void;
}

/** Shows what a command has to say, for a person or for a program. */
export interface Writer {
  readonly progress: (line: string) => void;
  readonly result: (output: Output) => void;
  readonly error: (message: string) => void;
}

function textWriter({ print, printError }: Terminal): Writer {
  return {
    progress: print,
    result: ({ text }) => {
      [text].filter(Boolean).forEach(print);
    },
    error: printError,
  };
}

// One value on the standard output, whatever happens: a program reads nothing else.
function jsonWriter({ print }: Terminal): Writer {
  return {
    progress: () => undefined,
    result: ({ value }) => {
      print(JSON.stringify(value));
    },
    error: (message) => {
      print(JSON.stringify({ error: message }));
    },
  };
}

/** The writer of a command line: one JSON value with `--json`, a text without. */
export function writerFor(words: readonly string[], terminal: Terminal): Writer {
  return words.includes('--json') ? jsonWriter(terminal) : textWriter(terminal);
}
