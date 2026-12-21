/** Headers by name. */
export type HeaderValues = Readonly<Record<string, string>>;

/** Sets the headers of a response, and returns it. */
export function setHeaders(response: Response, values: HeaderValues): Response {
  for (const [name, value] of Object.entries(values)) {
    response.headers.set(name, value);
  }

  return response;
}
