import type { Fields, FormSchema } from '../schema/index.ts';
import { mediaType, readBody, unsupportedMedia } from './body.ts';

// A browser sends an empty file without a name for a field that the user left alone. Bun gives it no name at all.
function isFilled(sent: string | File): boolean {
  return typeof sent === 'string' || Boolean(sent.name) || sent.size > 0;
}

/** The fields of a form, not checked yet, its files included. */
export async function readForm(request: Request, schema: FormSchema<Fields>): Promise<unknown> {
  if (mediaType(request) !== 'multipart/form-data') {
    throw unsupportedMedia('multipart/form-data');
  }

  const headers = { 'Content-Type': String(request.headers.get('Content-Type')) };
  const sent = await readBody(request, schema.largest, (bytes) => new Response(bytes, { headers }).formData());

  return schema.readFields((name) => sent.getAll(name).filter(isFilled));
}
