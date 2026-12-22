import { expect, test } from 'bun:test';

import { Html, html } from '../../src/docs/html.ts';

test('a value is escaped, and HTML is not escaped twice', () => {
  const bold = html`<b>${'<i> & "a"'}</b>`;

  expect(bold).toEqual(new Html('<b>&lt;i&gt; &amp; &quot;a&quot;</b>'));
  expect(html`<p>${bold}${3}${[bold, bold]}</p>`.text).toBe(`<p>${bold.text}3${bold.text}${bold.text}</p>`);
});
