// The script of the page: the one file that a browser runs, served as it is written here.

/**
 * What a form sends, from its `data-` attributes.
 *
 * @typedef {{ readonly method?: string, readonly path?: string }} Operation
 */

/**
 * The values given in a place of the request, `path`, `query`, `header` or `form`, without the inputs left empty.
 *
 * @param {FormData} fields
 * @param {string} place
 * @returns {[name: string, value: string | File][]}
 */
function valuesIn(fields, place) {
  return Array.from(fields.entries())
    .filter(([name, value]) => name.startsWith(`${place}.`) && value !== '')
    .map(([name, value]) => [name.slice(place.length + 1), value]);
}

/** @param {string | File | null} value */
function textOf(value) {
  return typeof value === 'string' ? value : '';
}

/**
 * @param {string} path
 * @param {FormData} fields
 */
function urlOf(path, fields) {
  const filled = path.replace(/\{(\w+)\}/g, (_match, /** @type {string} */ name) =>
    encodeURIComponent(textOf(fields.get(`path.${name}`))),
  );
  const query = new URLSearchParams();

  for (const [name, value] of valuesIn(fields, 'query')) {
    query.append(name, textOf(value));
  }

  return query.size > 0 ? `${filled}?${query.toString()}` : filled;
}

/** @param {FormData} fields */
function formOf(fields) {
  const form = new FormData();

  for (const [name, value] of valuesIn(fields, 'form')) {
    form.append(name, value);
  }

  return form;
}

/**
 * @param {FormData} fields
 * @param {string} token
 */
function headersOf(fields, token) {
  const headers = new Headers({ Accept: 'application/json' });

  if (token !== '') {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (fields.has('json')) {
    headers.set('Content-Type', 'application/json');
  }

  for (const [name, value] of valuesIn(fields, 'header')) {
    headers.set(name, textOf(value));
  }

  return headers;
}

/**
 * The body of a request: the JSON written, or the fields of a form, whose type the browser sets with its boundary.
 *
 * @param {FormData} fields
 */
function bodyOf(fields) {
  const isForm = Array.from(fields.keys()).some((name) => name.startsWith('form.'));

  return isForm ? formOf(fields) : fields.get('json');
}

/**
 * The request that a form describes: `path.id`, `query.sort`, then `json` or `form.photo`.
 *
 * @param {Operation} operation
 * @param {FormData} fields
 * @param {string} token
 * @returns {[url: string, init: RequestInit]}
 */
export function requestOf({ method = 'GET', path = '/' }, fields, token) {
  return [urlOf(path, fields), { method, headers: headersOf(fields, token), body: bodyOf(fields) }];
}

/** @param {string} text */
function pretty(text) {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/**
 * Sends a request, and gives its answer as a text: the status, the time, and the JSON.
 *
 * @param {string} url
 * @param {RequestInit} init
 */
export async function send(url, init) {
  const start = performance.now();
  const response = await fetch(url, init);
  const text = await response.text();
  const time = Math.round(performance.now() - start);

  return `${String(response.status)} ${response.statusText} in ${String(time)} ms\n\n${pretty(text)}`.trimEnd();
}

/**
 * What the script reads of the page.
 *
 * @typedef {{ readonly dataset: Operation, querySelector(selector: string): { textContent: string } }} RequestForm
 * @typedef {{ preventDefault(): void, readonly target: RequestForm }} Submission
 * @typedef {{
 *   addEventListener(type: 'submit', listener: (event: Submission) => Promise<void>): void,
 *   querySelector(selector: string): { readonly value: string },
 * }} DocsPage
 */

/**
 * Sends the request of a form of the page when it is submitted, and shows its answer under it.
 *
 * @param {DocsPage} page
 * @param {(form: RequestForm) => FormData} read
 */
export function listen(page, read) {
  page.addEventListener('submit', async (event) => {
    event.preventDefault();

    const { target } = event;
    const answer = target.querySelector('output');
    const request = requestOf(target.dataset, read(target), page.querySelector('#token').value.trim());

    answer.textContent = 'Sending…';
    answer.textContent = await send(...request).catch(String);
  });
}
