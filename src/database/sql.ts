/** A value that SQLite binds. */
export type SqlValue = string | number | null;

const namePattern = /^[a-z_]\w*$/i;

/** The name, once it is safe inside a statement. Names come from the code; a value always goes in a placeholder. */
export function checkName(name: string): string {
  if (!namePattern.test(name)) {
    throw new TypeError(`${JSON.stringify(name)} is not a name of a table or a field: use letters, digits and _.`);
  }

  return name;
}

/** The expression that reads a field of the JSON document of a row, or its id. */
export function fieldExpression(field: string): string {
  return field === 'id' ? 'id' : `json_extract(document, '$.${checkName(field)}')`;
}

/** The clause that keeps the rows whose fields hold the values, `null` included; empty without a field. */
export function whereClause(fields: readonly string[]): string {
  const conditions = fields.map((field) => `${fieldExpression(field)} IS ?`);

  return conditions.length === 0 ? '' : `WHERE ${conditions.join(' AND ')}`;
}

/** The clause of a sort such as `name` or `-id`. The id settles equal values, so that pages never overlap. */
export function orderClause(sort: string): string {
  const field = sort.replace(/^-/, '');

  return `ORDER BY ${fieldExpression(field)} ${sort === field ? 'ASC' : 'DESC'}, id`;
}

/** The value as SQLite compares it with a field of a document: JSON booleans are read as 1 and 0. */
export function toSql(value: SqlValue | boolean): SqlValue {
  return typeof value === 'boolean' ? Number(value) : value;
}
