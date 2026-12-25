import { lines } from "./bakery.ts";
import { q } from "./db.ts";

// Fixed answers instead of free text: this demo is public, so nobody can leave a message or a name for others here.
export const ROLES = ["Owner", "Kitchen manager", "Head baker"];
export const REASONS = {
  released: ["The supplier confirmed that this lot is not affected", "The label shows a code that is not in the notice", "The recall was corrected or cancelled"],
  removed: ["Thrown away", "Sent back to the supplier"],
  undone: ["Decided too early"],
};
export type Action = keyof typeof REASONS;

export const isDecision = (b: any): b is { action: Action; reason: string; role: string } =>
  Object.hasOwn(REASONS, b?.action) && REASONS[b.action as Action].includes(b.reason) && ROLES.includes(b.role);

/** The only way a hold ends. No agent and no rule calls this. False when the delivery is not on hold or being checked in a current case. */
export async function decideByHand(caseId: number, lineId: string, d: { action: Action; reason: string; role: string }): Promise<boolean> {
  const line = lines.find((l) => l.id === lineId);
  const [saved] = await q(
    `insert into decisions (case_id, line_id, action, reason, role) select ?1,?2,?3,?4,?5 where exists
     (select 1 from findings f where f.case_id = ?1 and f.line_id = ?2 and f.verdict <> 'no_match') and not exists (select 1 from cases n where n.reopens = ?1) returning id`,
    [caseId, lineId, d.action, d.reason, d.role],
  );
  if (!saved || !line) return false;
  const did = { released: "released", removed: "took out", undone: "put back on hold" }[d.action];
  await q("insert into trace (case_id, key, agent, summary, provider) values (?1,?2,'Person',?3,'person')", [caseId, `person:${saved.id}`, `${d.role} ${did} ${line.brand} ${line.name}. ${d.reason}`]);
  return true;
}
