import { q, qAll } from "./db.ts";
import { fetchNotice, noticeId, saveNotice } from "./notice.ts";

const latest = async (id: string) => (await q("select max(id) id from notice_versions where notice_id = ?1", [id]))[0].id as number | null;

/**
 * The newest saved version of a notice, reading the FDA page only if we have none. Null when it is not about food.
 * The FDA site turns Cloudflare's network away, so on the live site notices arrive through scripts/collect.ts.
 */
export async function findNotice(url: string): Promise<number | null> {
  const id = noticeId(url);
  const saved = await latest(id);
  if (saved) return saved;
  const n = await fetchNotice(url);
  await qAll(saveNotice(n));
  return latest(id);
}
