import { createHash } from 'node:crypto';

import type { z } from 'zod';

import type { Info } from '../openapi/index.ts';
import { outputSchema, type Route, successStatus } from '../routing/index.ts';
import { type JsonSchema, jsonSchemaOf } from '../validation/index.ts';
import { Html, html } from './html.ts';

const style = `
  :root { color-scheme: light dark; }
  body { font: 16px/1.5 system-ui, sans-serif; max-width: 52rem; margin: 0 auto; padding: 2rem 1rem; }
  section { border-top: 1px solid #8886; padding: 1rem 0; }
  h2 { font: 600 1rem ui-monospace, monospace; margin: 0; overflow-wrap: anywhere; }
  h2 b { display: inline-block; min-width: 4.5rem; }
  p { margin: .25rem 0; }
  pre { background: #8882; border-radius: .5rem; overflow-x: auto; padding: .75rem; font-size: .85rem; }
`;

// The policy names the exact text of the tag.
const styleTag = new Html(`<style>${style}</style>`);

// The page runs no script and loads nothing: its own style is all it is allowed.
const policy = `default-src 'none'; style-src 'sha256-${createHash('sha256').update(style).digest('base64')}'`;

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

function section(route: Route): Html {
  const { method, path, contract } = route;
  const access = contract.session ? ', with a session' : '';

  return html`<section>
    <h2><b>${method}</b> ${path}</h2>
    <p>${contract.summary ?? ''}</p>
    <p>Answers ${successStatus(route)}${access}.</p>
    ${blocks(route)}
  </section>`;
}

/** The page that shows every route to a developer. */
export function docsPage({ title, version }: Info, routes: readonly Route[]): Response {
  const page = html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${title}</title>
        ${styleTag}
      </head>
      <body>
        <h1>${title}</h1>
        <p>Version ${version}. The OpenAPI document is on <a href="/openapi.json">/openapi.json</a>.</p>
        ${routes.map(section)}
      </body>
    </html>`;
  const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': policy };

  return new Response(page.text, { headers: { ...headers, 'Cache-Control': 'no-store' } });
}
