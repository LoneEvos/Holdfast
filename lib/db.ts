import { env } from "cloudflare:workers";

export type Row = Record<string, any>;

/** One query on the Cloudflare D1 (SQLite) database. Values go in as ?1, ?2 and so on. Tables are in migrations/. */
export async function q(sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await env.DB.prepare(sql).bind(...params).all<Row>()).results;
}

/** Several statements in one trip to the database: all of them happen, or none. */
export async function qAll(statements: [string, unknown[]][]): Promise<Row[][]> {
  if (!statements.length) return [];
  return (await env.DB.batch<Row>(statements.map(([sql, params]) => env.DB.prepare(sql).bind(...params)))).map((r) => r.results);
}
