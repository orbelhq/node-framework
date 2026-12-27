/** How long a text of the log may be. */
export const longestText = 500;

// The shapes that `sensitiveText` refuses in the schema of the log format.
const shapes: readonly RegExp[] = [
  // An email address, from the character before the @: from its first one, a long text would take a quadratic time.
  /[^\s@]@[^\s@]+\.[^\s@]/,
  // An IPv4 address, then an IPv6 one.
  /[0-9]{1,3}(\.[0-9]{1,3}){3}/,
  /([0-9A-Fa-f]{1,4}:){2}([0-9A-Fa-f]{1,4}:|:)/,
  // A phone number.
  /(^|[^0-9A-Za-z-])\+?[0-9]([ .()]{0,2}[0-9]){8}/,
  // A full address.
  /:\/\//,
  // A Bearer token, a JSON Web Token, then a secret with its value.
  /[Bb]earer [A-Za-z0-9._~+/=-]{16}/,
  /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]/,
  /([Pp]assword|[Tt]oken|[Ss]ecret|[Cc]ookie)=[^\s]/,
];

/**
 * Whether a text has the shape of what the log never holds, such as an email address or a token. A net, not a proof: it
 * does not know the name of a person.
 */
export function isSensitive(text: string): boolean {
  return shapes.some((shape) => shape.test(text));
}
