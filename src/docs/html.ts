/** Text that is already HTML. */
export class Html {
  readonly text: string;

  constructor(text: string) {
    this.text = text;
  }
}

type Content = Html | string | number | readonly Html[];

const entities: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

function write(content: Content): string {
  if (content instanceof Html) {
    return content.text;
  }

  return typeof content === 'object' ? content.map(write).join('') : escapeText(String(content));
}

function escapeText(text: string): string {
  return text.replace(/[&<>"]/g, (character) => String(entities[character]));
}

/** Writes HTML, with every value escaped but what is already HTML: `` html`<h1>${title}</h1>` ``. */
export function html(texts: TemplateStringsArray, ...contents: readonly Content[]): Html {
  return new Html(String.raw({ raw: texts }, ...contents.map(write)));
}
