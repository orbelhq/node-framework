/**
 * The text of a time in UTC, as JSON has it, from the one of a database. A time without a zone is in UTC, as every time
 * that Orbel writes. What is no time for JavaScript, such as `infinity`, stays as it is.
 */
export function instantOf(text: string): string {
  const zoned = /(z|[+-]\d\d(:?\d\d)?)$/i.test(text) ? text : `${text}Z`;
  // PostgreSQL shortens a zone to its hours.
  const time = new Date(zoned.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));

  return Number.isNaN(time.getTime()) ? text : time.toISOString();
}
