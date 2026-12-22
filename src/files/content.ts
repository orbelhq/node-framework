/** A type that the first bytes of a file tell, and the extension of its files. */
interface Signature {
  readonly type: string;
  readonly extension: string;
  readonly pattern: RegExp;
}

// The first bytes, in hexadecimal.
const signatures: readonly Signature[] = [
  { type: 'image/jpeg', extension: 'jpg', pattern: /^ffd8ff/ },
  { type: 'image/png', extension: 'png', pattern: /^89504e470d0a1a0a/ },
  { type: 'image/gif', extension: 'gif', pattern: /^474946383[79]61/ },
  { type: 'image/webp', extension: 'webp', pattern: /^52494646.{8}57454250/ },
  { type: 'application/pdf', extension: 'pdf', pattern: /^255044462d/ },
];

/** What the content of a file tells of it: a JPEG, PNG, GIF or WebP image, or a PDF; nothing for another file. */
export async function signatureOf(file: File): Promise<Signature | undefined> {
  const start = Buffer.from(await file.slice(0, 12).arrayBuffer()).toString('hex');

  return signatures.find(({ pattern }) => pattern.test(start));
}

// The content of these types would have told them.
function typeWithout({ type }: File): string {
  return signatures.some((signature) => signature.type === type) ? 'application/octet-stream' : type;
}

/**
 * The same file with the type that its content tells. The type that the client gave stays for a content that tells
 * nothing, unless it is one that the content would have told: a page sent as `image/png` is no image.
 */
export async function withTrueType(file: File): Promise<File> {
  const signature = await signatureOf(file);

  return new File([file], file.name, { type: signature?.type ?? typeWithout(file) });
}
