import { randomUUID } from 'node:crypto';
import { extname, join } from 'node:path';

import { signatureOf } from './content.ts';
import { PrivateFiles } from './files.ts';

// Images, documents, sound, video and archives: never what a server could run, or a browser show as a page, such as
// php, html, svg or xml.
const safeExtensions: ReadonlySet<string> = new Set([
  ...['.jpg', '.jpeg', '.png', '.gif', '.webp', '.avif', '.heic', '.bmp', '.tif', '.tiff', '.ico', '.pdf', '.txt'],
  ...['.csv', '.md', '.json', '.rtf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp'],
  ...['.mp3', '.wav', '.ogg', '.oga', '.flac', '.m4a', '.aac', '.mp4', '.m4v', '.mov', '.webm', '.ogv', '.avi'],
  ...['.mkv', '.zip', '.gz', '.tgz', '.bz2', '.xz', '.7z', '.rar', '.tar', '.epub'],
]);

function safeExtension(name: string): string {
  const extension = extname(name).toLowerCase();

  return safeExtensions.has(extension) ? extension : '';
}

const storedPath = /^uploads\/([a-z\d_]+)\/([a-z\d-]+(?:\.[a-z\d]+)?)$/;

async function extensionOf(file: File): Promise<string> {
  const signature = await signatureOf(file);

  return signature === undefined ? safeExtension(file.name) : `.${signature.extension}`;
}

/** The files that the clients sent: `app.uploads`, in the folder `UPLOAD_PATH`. */
export class Uploads {
  readonly #root: string;

  constructor(root: string) {
    this.#root = root;
  }

  /**
   * Keeps a file in a folder of the uploads, for this user only, and gives its path in the storage:
   * `uploads/avatars/0b0e7c1e-52b1-4a50-9d0e-0c5d5c9f0a01.png`. Its name is random. Its extension comes from its
   * content, or from the name that the client gave when it is the one of a document, an image, a media or an archive.
   */
  async store(file: File, folder: string): Promise<string> {
    if (!/^[a-z][a-z\d]*(_[a-z\d]+)*$/.test(folder)) {
      throw new TypeError(`${JSON.stringify(folder)} is no name of a folder: write it as user_photos.`);
    }

    const name = `${randomUUID()}${await extensionOf(file)}`;

    await new PrivateFiles(join(this.#root, folder)).write(name, await file.bytes());

    return `uploads/${folder}/${name}`;
  }

  /**
   * Where the file of a path that `store` gave is on the disk, to send it: `undefined` for any other path, so that no
   * text of a client reaches another file. The file may be missing.
   *
   * Check first that the client may read it, and send `Content-Disposition: attachment` with a file that is no image.
   */
  locate(path: string): string | undefined {
    const [, folder, name] = storedPath.exec(path) ?? [];

    return folder && name && join(this.#root, folder, name);
  }

  /** Deletes the file of a path that `store` gave, and tells whether there was one. */
  async delete(path: string): Promise<boolean> {
    const [, folder, name] = storedPath.exec(path) ?? [];

    return folder !== undefined && name !== undefined && new PrivateFiles(join(this.#root, folder)).remove(name);
  }
}
