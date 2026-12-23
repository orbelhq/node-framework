import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import type { z } from 'zod';

import type { Info } from '../openapi/index.ts';
import { outputSchema, publicPath, type Route, successStatus } from '../routing/index.ts';
import { type JsonSchema, jsonSchemaOf } from '../validation/index.ts';
import { requestForm } from './form.ts';
import { Html, html } from './html.ts';

const style = `
  :root { color-scheme: light dark; --line: #8883; --soft: #8881; --muted: #8a8d96; --brand: #f2561c; }
  * { box-sizing: border-box; }
  body { font: 14px/1.55 system-ui, sans-serif; margin: 0; }
  code, pre, input, select, textarea, output, nav, h2 { font-family: ui-monospace, Menlo, Consolas, monospace; }
  header { align-items: center; border-bottom: 1px solid var(--line); display: flex; flex-wrap: wrap; gap: .75rem;
    padding: .75rem 1.25rem; }
  header label { display: flex; white-space: nowrap; margin: 0 0 0 auto; }
  header a { color: inherit; }
  h1 { font-size: 1rem; margin: 0; }
  nav { border-right: 1px solid var(--line); height: 100vh; overflow: auto; padding: 1rem; position: sticky; top: 0; }
  nav a { color: inherit; display: block; font-size: .8rem; overflow-wrap: anywhere; padding: .25rem 0;
    text-decoration: none; }
  nav a:hover { color: var(--brand); }
  .layout { display: grid; grid-template-columns: 17rem minmax(0, 1fr); }
  section { border-bottom: 1px solid var(--line); display: grid; gap: 1rem 2rem;
    grid-template-columns: repeat(2, minmax(0, 1fr)); padding: 1.5rem; }
  h2 { font-size: 1rem; margin: 0; overflow-wrap: anywhere; }
  b { color: var(--brand); display: inline-block; min-width: 4rem; }
  p { margin: .25rem 0; }
  label { align-items: center; color: var(--muted); display: grid; gap: .25rem .75rem; margin-bottom: .75rem; }
  input, select, textarea { background: transparent; border: 1px solid var(--line); border-radius: .4rem;
    color: CanvasText; font-size: .8rem; padding: .5rem; width: 100%; }
  textarea { field-sizing: content; min-height: 6rem; }
  button { background: var(--brand); border: 0; border-radius: .4rem; color: #fff; cursor: pointer; font-weight: 600;
    padding: .55rem 1.1rem; }
  pre, output { background: var(--soft); border-radius: .4rem; display: block; font-size: .8rem; margin-top: .75rem;
    max-height: 30rem; overflow: auto; padding: .75rem; white-space: pre-wrap; overflow-wrap: anywhere; }
  output:empty { display: none; }
  @media (max-width: 60rem) { .layout, section { grid-template-columns: minmax(0, 1fr); } nav { display: none; } }
`;

const start = `
  import { listen } from '/docs/client.js';

  listen(document, (form) => new FormData(form));
`;

// The policy names the exact text of the tags.
const styleTag = new Html(`<style>${style}</style>`);
const startTag = new Html(`<script type="module">${start}</script>`);

function hashOf(text: string): string {
  return `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
}

// The page runs its own script, which sends requests to this API only. Nothing else is allowed.
const policy = [
  "default-src 'none'",
  `style-src ${hashOf(style)}`,
  `script-src 'self' ${hashOf(start)}`,
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

function schemaBlock(name: string, schema: JsonSchema): Html {
  return html`<details>
    <summary>${name}</summary>
    <pre>${JSON.stringify(schema, null, 2)}</pre>
  </details>`;
}

function inputBlocks(name: string, schema: z.ZodType | undefined): readonly Html[] {
  return schema ? [schemaBlock(name, jsonSchemaOf(schema, 'input'))] : [];
}

function blocks({ contract: { query, body, returns } }: Route): readonly Html[] {
  const shown = returns ? [schemaBlock('Data', outputSchema(returns))] : [];

  return [...inputBlocks('Query', query), ...inputBlocks('Body', body), ...shown];
}

function anchorOf({ method, path }: Route): string {
  return `${method.toLowerCase()}${publicPath(path)}`;
}

function link(route: Route): Html {
  return html`<a href="#${anchorOf(route)}"><b>${route.method}</b> ${publicPath(route.path)}</a>`;
}

function section(route: Route): Html {
  const { method, path, contract } = route;
  const access = contract.session ? ', with a session' : '';

  return html`<section id="${anchorOf(route)}">
    <div>
      <h2><b>${method}</b> ${publicPath(path)}</h2>
      <p>${contract.summary ?? ''}</p>
      <p>Answers ${successStatus(route)}${access}.</p>
      ${blocks(route)}
    </div>
    ${requestForm(route)}
  </section>`;
}

function head({ title }: Info): Html {
  return html`<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
    ${styleTag}
  </head>`;
}

function header({ title, version }: Info): Html {
  return html`<header>
    <h1>${title}</h1>
    <span>Version ${version}</span>
    <a href="/openapi.json">/openapi.json</a>
    <label>Bearer token <input id="token" autocomplete="off" spellcheck="false" placeholder="optional" /></label>
  </header>`;
}

function served(text: string, type: string): Response {
  const headers = { 'Content-Type': `${type}; charset=utf-8`, 'Content-Security-Policy': policy };

  return new Response(text, { headers: { ...headers, 'Cache-Control': 'no-store' } });
}

/** The page that shows every route to a developer, each with a form that sends a request to it. */
export function docsPage(info: Info, routes: readonly Route[]): Response {
  const page = html`<!doctype html>
    <html lang="en">
      ${head(info)}
      <body>
        ${header(info)}
        <div class="layout">
          <nav>${routes.map(link)}</nav>
          <main>${routes.map(section)}</main>
        </div>
        ${startTag}
      </body>
    </html>`;

  return served(page.text, 'text/html');
}

/** The script of the page. */
export function docsScript(): Response {
  return served(readFileSync(new URL('client.js', import.meta.url), 'utf8'), 'text/javascript');
}
