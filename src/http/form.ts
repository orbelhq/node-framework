import type { FieldsReader } from '../validation/index.ts';
import { mediaType, readBody, unsupportedMedia } from './body.ts';

// The largest form read, in memory, 10 MB.
const largestForm = 10 << 20;

// A browser sends an empty file without a name for a field that the user left alone. Bun gives it no name at all.
function isFilled(sent: string | File): boolean {
  return typeof sent === 'string' || Boolean(sent.name) || sent.size > 0;
}

/** The declared fields of a form, not checked yet, its files included. */
export async function readForm(request: Request, fields: FieldsReader): Promise<Readonly<Record<string, unknown>>> {
  if (mediaType(request) !== 'multipart/form-data') {
    throw unsupportedMedia('multipart/form-data');
  }

  const headers = { 'Content-Type': String(request.headers.get('Content-Type')) };
  const sent = await readBody(request, largestForm, (bytes) => new Response(bytes, { headers }).formData());

  return fields.read((name) => sent.getAll(name).filter(isFilled));
}
