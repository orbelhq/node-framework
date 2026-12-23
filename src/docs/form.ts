import { bodyOf, parametersOf, type RequestBody } from '../openapi/index.ts';
import { publicPath, type Route } from '../routing/index.ts';
import type { JsonSchema, ObjectJsonSchema } from '../validation/index.ts';
import { exampleOf } from './example.ts';
import { type Html, html } from './html.ts';

/** An input of a form. The script of the page reads its place in the request from its name. */
interface Input {
  readonly name: string;
  readonly schema: JsonSchema;
  readonly value: string;
  readonly isRequired: boolean;
}

function choices({ name }: Input, values: readonly unknown[]): Html {
  return html`<select name="${name}">
    ${['', ...values].map((value) => html`<option>${String(value)}</option>`)}
  </select>`;
}

function isFile(schema: JsonSchema): boolean {
  return schema['format'] === 'binary';
}

function isFileList({ items: element }: JsonSchema): boolean {
  return typeof element === 'object' && isFile(element as JsonSchema);
}

function typed({ name, value, isRequired }: Input): Html {
  return html`<input name="${name}" value="${value}" ${isRequired ? 'required' : 'placeholder=optional'} />`;
}

function valueInput(input: Input): Html {
  const { enum: values } = input.schema;

  return Array.isArray(values) ? choices(input, values) : typed(input);
}

function control(input: Input): Html {
  const { name, schema } = input;

  if (isFile(schema)) {
    return html`<input type="file" name="${name}" />`;
  }

  return isFileList(schema) ? html`<input type="file" name="${name}" multiple />` : valueInput(input);
}

function field(input: Input): Html {
  return html`<label><code>${input.name.replace(/^\w+\./, '')}</code> ${control(input)}</label>`;
}

// A value of the path is always needed: it starts with an example. One of the query is left to the reader.
function parameterField({ name, in: place, schema, required }: ReturnType<typeof parametersOf>[number]): Html {
  const value = place === 'path' ? String(exampleOf(schema)) : '';

  return field({ name: `${place}.${name}`, schema, value, isRequired: required });
}

function textWritten(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function formFields({ properties, required = [] }: ObjectJsonSchema): readonly Html[] {
  return Object.entries(properties).map(([name, schema]) =>
    field({
      name: `form.${name}`,
      schema,
      value: textWritten(exampleOf(schema)),
      isRequired: required.includes(name),
    }),
  );
}

function jsonField(schema: JsonSchema): Html {
  const example = JSON.stringify(exampleOf(schema), null, 2);

  return html`<label><code>Body</code> <textarea name="json" spellcheck="false">${example}</textarea></label>`;
}

function bodyFields({ type, schema }: RequestBody): readonly Html[] {
  return type === 'multipart/form-data' ? formFields(schema as ObjectJsonSchema) : [jsonField(schema)];
}

/** The form that sends a request to a route, filled with an example of what it takes. */
export function requestForm(route: Route): Html {
  const body = bodyOf(route);

  return html`<form data-method="${route.method}" data-path="${publicPath(route.path)}">
    ${parametersOf(route).map(parameterField)} ${body ? bodyFields(body) : []}
    <button>Send request</button>
    <output></output>
  </form>`;
}
