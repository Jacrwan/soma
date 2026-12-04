/**
 * Tables whose migration hasn't run on this database (2026-12-04). The first
 * "table not found" answer marks the table for this page load, and callers
 * stop asking: before, every refresh of What changed asked block_moves again,
 * dozens of 404s a minute. A reload after the migration runs asks again.
 */
type PgError = { code?: string; message?: string } | null | undefined;

// PGRST205 is PostgREST's "table not in schema cache"; 42P01 is Postgres's "relation does not exist".
export const isMissingTable = (e: PgError) =>
  !!e && (e.code === 'PGRST205' || e.code === '42P01' || /could not find the table|relation .* does not exist/i.test(e.message ?? ''));

const missing = new Set<string>();

/** True once this page load has learned the table isn't there. */
export const tableMissing = (table: string) => missing.has(table);

/** Remember the table is missing when this error says so. Returns whether it did. */
export function noteMissing(table: string, e: PgError): boolean {
  if (!isMissingTable(e)) return false;
  missing.add(table);
  return true;
}
