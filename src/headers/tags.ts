/** The `ETag` of a body once compressed: two encodings of a resource are never the same bytes. */
export function gzipTag(tag: string): string {
  return tag.replace(/"$/, '-gzip"');
}

/** The tag of the resource behind the one of its compressed body. Any other tag stays as it is. */
export function resourceTag(tag: string): string {
  return tag.replace(/-gzip"$/, '"');
}
