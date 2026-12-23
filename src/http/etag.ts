import { createHash } from 'node:crypto';

import { resourceTag } from '../headers/index.ts';
import { Problem } from '../problem/index.ts';
import { type Output, VersionedOutput } from '../routing/index.ts';

/** The strong `ETag` of a body: the first 128 bits of its SHA-256. */
export function entityTag(body: string): string {
  return `"${createHash('sha256').update(body).digest().subarray(0, 16).toString('base64url')}"`;
}

/** The strong `ETag` of a version: `3` is `"3"`. */
export function versionTag(version: number | string): string {
  if (!/^[\x21\x23-\x7E]*$/.test(String(version))) {
    throw new TypeError('A version is printable ASCII, without a space nor a quote.');
  }

  return `"${String(version)}"`;
}

/** The `ETag` of a value: the version that its output names, or the tag of its body. */
export function shownTag<T>(output: Output<T>, value: T, body: string): string {
  return output instanceof VersionedOutput ? versionTag(output.versionOf(value)) : entityTag(body);
}

// A list of tags such as `"abc", W/"def"`, or `*`. Text that is no tag is skipped, and the tag
// of a compressed body names its resource.
function listedTags(header: string | null): readonly string[] {
  return (header?.match(/(W\/)?"[^"]*"|\*/g) ?? []).map(resourceTag);
}

function opaqueTag(tag: string): string {
  return tag.replace(/^W\//, '');
}

/** Whether `If-None-Match` names the tag. The comparison is weak (RFC 9110 §13.1.2): `W/` counts on neither side. */
export function matchesWeakly(header: string | null, tag: string): boolean {
  return listedTags(header).some((listed) => listed === '*' || opaqueTag(listed) === opaqueTag(tag));
}

// The comparison of If-Match is strong (RFC 9110 §13.1.1): a weak tag never matches.
function matchesStrongly(header: string, tag: string): boolean {
  return listedTags(header).some((listed) => listed === '*' || listed === tag);
}

/** Throws a `412` when `If-Match` does not name the tag of the current resource, or when `If-None-Match` does. */
export function checkTag(headers: Headers, tag: string): void {
  const expected = headers.get('If-Match');

  if (expected !== null && !matchesStrongly(expected, tag)) {
    throw new Problem(412, 'If-Match does not name the current version of the resource: read it again, then retry.');
  }

  refuseMatch(headers.get('If-None-Match'), tag);
}

function refuseMatch(unexpected: string | null, tag: string): void {
  if (matchesWeakly(unexpected, tag)) {
    throw new Problem(412, 'If-None-Match names the current version of the resource: it was not changed.');
  }
}
