interface Kept {
  readonly status: number;
  readonly headers: [string, string][];
  readonly body: string;
}

/** The answer of a request, as a text that a column holds. Its body is in base64: it may be no text. */
export async function keptText(response: Response): Promise<string> {
  const body = Buffer.from(await response.arrayBuffer()).toString('base64');
  const kept: Kept = { status: response.status, headers: [...response.headers], body };

  return JSON.stringify(kept);
}

/** The answer that a text of `keptText` holds. */
export function keptResponse(text: string): Response {
  const { status, headers, body } = JSON.parse(text) as Kept;

  // A 204 has no body, not even an empty one.
  return new Response(body === '' ? null : Buffer.from(body, 'base64'), { status, headers });
}
