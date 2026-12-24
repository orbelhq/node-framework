import { withTrueType } from '../filesystem/index.ts';
import type { FieldsReader } from '../validation/index.ts';
import { mediaType, readBody, unsupportedMedia } from './body.ts';

/** The largest form read, in memory, 10 MB, unless the route takes another one. */
export const largestForm = 10 << 20;

// A browser sends an empty file without a name for a field that the user left alone. Bun gives it no name at all.
function isFilled(sent: string | File): boolean {
  return typeof sent === 'string' || Boolean(sent.name) || sent.size > 0;
}

type Entry = readonly [name: string, value: string | File];

// The type of a file comes from its content, so that a contract which asks for an image gets one.
async function withContentType([name, value]: Entry): Promise<Entry> {
  return [name, typeof value === 'string' ? value : await withTrueType(value)];
}

function valuesOf(entries: readonly Entry[], name: string): readonly (string | File)[] {
  return entries.flatMap(([field, value]) => (field === name ? [value] : []));
}

/** The declared fields of a form, not checked yet, its files included. */
export async function readForm(
  request: Request,
  fields: FieldsReader,
  largest = largestForm,
): Promise<Readonly<Record<string, unknown>>> {
  if (mediaType(request) !== 'multipart/form-data') {
    throw unsupportedMedia(request, 'multipart/form-data');
  }

  const headers = { 'Content-Type': String(request.headers.get('Content-Type')) };
  const form = await readBody(request, largest, (bytes) => new Response(bytes, { headers }).formData());

  const filled = [...form].filter(([, value]) => isFilled(value));
  const sent = await Promise.all(filled.map(withContentType));

  return fields.read((name) => valuesOf(sent, name));
}
