import { relative } from 'node:path';
import { pathToFileURL } from 'node:url';

import { isSensitive, longestText } from './sensitive.ts';

const most = 50;
const scheme = 'file://';

// A message may hold lines that look like places: what follows it is the stack alone.
function framesOf({ stack, message }: Error): readonly string[] {
  // Code may give any value to both.
  const [told = '', text = ''] = [stack, message].map(String);
  const start = told.indexOf(text);

  return told.slice(start === -1 ? 0 : start + text.length).split('\n');
}

// `at pay (/app/src/pay.ts:48:5)`, `at async file:///app/src/pay.ts:48:5`, but not `at Array.map (<anonymous>)`.
function locationOf(frame: string): string {
  const place = /^\s+at (?:async )?(.+:\d+:\d+)\)?$/.exec(frame)?.[1] ?? '';

  return frame.endsWith(')') ? place.slice(place.indexOf(' (') + 2) : place;
}

// A module has an address, whose escapes are kept: to decode one that is wrong throws.
function fileOf(path: string, root: string): string {
  if (path.startsWith(scheme)) {
    return relative(pathToFileURL(root).pathname, path.slice(scheme.length));
  }

  return path.startsWith('/') ? relative(root, path) : path;
}

// The `@` of a package has the shape of an email address, and the schema refuses the others in a path.
function written(place: string): string {
  return place.replace(/[\s\p{Cc}?#@]/gu, '');
}

/** A path, or the address of a module, from the root of the project, as a place writes it. */
export function placeOf(path: string, root: string): string {
  return written(fileOf(path, root));
}

/** The places of an error, the nearest first, those that a line does not hold included. */
export function placesIn(error: Error, root: string): readonly string[] {
  return framesOf(error).flatMap((frame) => {
    const [, path, position = ''] = /^(file:\/\/\/.+|node:.+|\/.+?)(:\d+:\d+)$/.exec(locationOf(frame)) ?? [];

    return path === undefined ? [] : [`${placeOf(path, root)}${position}`];
  });
}

/**
 * Where an error comes from, the nearest place first: `src/orders/pay.ts:48:5`, from the root of the project. It never
 * holds the message of the error.
 */
export function placesOf(error: Error, root: string): readonly string[] {
  return placesIn(error, root)
    .filter((place) => place.length <= longestText && !isSensitive(place))
    .slice(0, most);
}
