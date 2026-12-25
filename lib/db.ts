import { env } from "cloudflare:workers";
import { fault } from "./practice.ts";

export type Row = Record<string, any>;

/** Practice runs have a database of their own, so nothing a judge breaks can reach the live holds. */
const db = () => (fault() ? env.PRACTICE : env.DB);

/** One query on the Cloudflare D1 (SQLite) database. Values go in as ?1, ?2 and so on. Tables are in migrations/. */
export async function q(sql: string, params: unknown[] = []): Promise<Row[]> {
  return (await db().prepare(sql).bind(...params).all<Row>()).results;
}

/** Several statements in one trip to the database: all of them happen, or none. */
export async function qAll(statements: [string, unknown[]][]): Promise<Row[][]> {
  if (!statements.length) return [];
  const d = db();
  return (await d.batch<Row>(statements.map(([sql, params]) => d.prepare(sql).bind(...params)))).map((r) => r.results);
}
