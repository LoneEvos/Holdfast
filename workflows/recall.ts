import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { challenge, judge, read, type Opinion } from "../lib/agents.ts";
import { lines, type Line } from "../lib/bakery.ts";
import { describe, keepHold, plan, reach, reasonOf, RELEASE } from "../lib/changes.ts";
import { q, qAll, type Row } from "../lib/db.ts";
import { practice, type Fault } from "../lib/practice.ts";
import { productText } from "../lib/openfda.ts";
import { byWords, candidates, closest, codeCheck, settle, shortlist, type Facts } from "../lib/rules.ts";
import { readOpenFda } from "../lib/watch.ts";

/** How this notice differs from the one of the case it reopens. named: deliveries the new text shares a word with. facts is set when no delivery needs the AI. */
type Change = { earlier: number; done: boolean; named: string[]; touched: string[]; codes: boolean; facts: Facts | null };

const AI = { retries: { limit: 3, delay: "10 seconds", backoff: "linear" }, timeout: "5 minutes" } as const;

/** One recall, start to finish. Each step's result is saved, so a crash resumes from the last finished one. */
export class RecallWorkflow extends WorkflowEntrypoint<Env, { caseId: number; fault?: Fault }> {
  async run(event: WorkflowEvent<{ caseId: number; fault?: Fault }>, real: WorkflowStep) {
    const { caseId, fault } = event.payload;
    const step = fault ? broken(real, caseId, fault) : real;
    try {
      if (fault === "feed") await step.do("read openFDA while it is down", () => readFeed(caseId, "down"));
      const change = await step.do("compare with earlier", () => compareWithEarlier(caseId));
      const facts = change?.facts ?? (await step.do("read notice", AI, (ctx) => readNotice(caseId, ctx.attempt)));
      const chosen = await step.do("shortlist deliveries", () => (change ? findChanged(caseId, facts, change) : findCandidates(caseId, facts)));
      // Two at a time keeps us inside the free AI limits.
      for (let i = 0; i < chosen.length; i += 2) {
        await Promise.all(chosen.slice(i, i + 2).map((l) => this.checkLine(step, caseId, facts, l)));
      }
      await step.do("finish", () => finish(caseId, "done", null));
      if (fault === "feed") await real.do("read openFDA again", QUICK, () => practice("none", () => readFeed(caseId, "back")));
    } catch (e) {
      // Never leave a case looking busy, or finished, when it is neither.
      await step.do("mark as stopped", () => finish(caseId, "failed", (e as Error).message));
    }
  }

  async checkLine(step: WorkflowStep, caseId: number, facts: Facts, line: Line) {
    let first: Opinion = { decision: "check", reason: "The AI could not be reached, so a person should look" };
    let second = first;
    try {
      first = await step.do(`judge ${line.id}`, AI, (ctx) => judgeLine(caseId, facts, line, ctx.attempt));
      second = await step.do(`challenge ${line.id}`, AI, (ctx) => challengeLine(caseId, facts, line, first, ctx.attempt));
    } catch {
      // Out of retries. Doubt goes to a person, never to "no match".
      second = { ...second, decision: "check" };
    }
    await step.do(`decide ${line.id}`, () => saveFinding(caseId, facts, line, first, second));
  }
}

const QUICK = { retries: { limit: 2, delay: "1 second", backoff: "constant" }, timeout: "2 minutes" } as const;

/** A practice run goes through the very same steps. This only adds the fault, shortens the waits, and lists every failed try. */
function broken(step: WorkflowStep, caseId: number, fault: Fault): WorkflowStep {
  type Work = (ctx: { attempt: number }) => Promise<unknown>;
  const wrap = (name: string, work: Work): Work => (ctx) =>
    practice(fault, async () => {
      try {
        if (fault === "crash" && name.startsWith("challenge") && ctx.attempt === 1) throw new Error("the run was cut off here");
        return await work(ctx);
      } catch (e) {
        await log(caseId, `failed:${name}:${ctx.attempt}`, "Failure", `Step "${name}", try ${ctx.attempt}: ${(e as Error).message.slice(0, 300)}`);
        throw e;
      }
    });
  return { do: (name: string, a: Work | object, b?: Work) => step.do(name, QUICK, wrap(name, b ?? (a as Work)) as never) } as unknown as WorkflowStep;
}

/** Only in practice: reads openFDA for real, once while it is switched off and once after it is back. */
async function readFeed(caseId: number, state: "down" | "back") {
  const ok = await readOpenFda(0);
  const [s] = await q("select ok_at from sources where name = 'openFDA'");
  await log(caseId, `feed:${state}`, "Watcher", ok ? "openFDA answers again and the missed days were read" : `openFDA could not be read. ${s?.ok_at ? `The last good copy is from ${s.ok_at} UTC and stays in use` : "There is no earlier copy"}. Recalls from the FDA announcements go on`);
}

async function log(caseId: number, key: string, agent: string, summary: string, provider = "code", ms = 0, attempt = 1) {
  await q(
    `insert into trace (case_id, key, agent, summary, provider, ms, attempt) values (?1,?2,?3,?4,?5,?6,?7) on conflict (case_id, key) do nothing`,
    [caseId, key, agent, summary, provider, ms, attempt],
  );
}

const LOG = "insert into trace (case_id, key, agent, summary) values (?1,?2,?3,?4) on conflict (case_id, key) do nothing";

/** For a reopened case: saves what changed in the notice, and works out what that can affect. Null for a new recall. */
async function compareWithEarlier(caseId: number): Promise<Change | null> {
  const [r] = await q(
    `select v.notice_id, v.body, o.id earlier, o.status, o.facts, was.body was from cases c join notice_versions v on v.id = c.version_id
     join cases o on o.id = c.reopens join notice_versions was on was.id = o.version_id where c.id = ?1`,
    [caseId],
  );
  if (!r) return null;
  const changes = describe(r.was, r.body);
  const labels = await q("select line_id, code from labels");
  const { touched, codes } = reach(r.notice_id, r.was, r.body, lines.map((l) => ({ ...l, code: allCodes(l, labels) })));
  const named = shortlist(productText(r.notice_id, r.body), lines).map((l) => l.id);
  const done = r.status === "done";
  let facts: Facts | null = null;
  // No delivery shares a word with the new text, or none with the changed part of it: nothing to ask the AI.
  if (!named.length) facts = { hazard: reasonOf(r.body), products: [] };
  else if (done && !touched.length && !codes) {
    const was: Facts = JSON.parse(r.facts ?? '{"hazard":"","products":[]}');
    facts = { ...was, hazard: changes.reason || !was.hazard ? reasonOf(r.body) : was.hazard };
  }
  await qAll([
    ["update cases set changes = ?2, facts = coalesce(?3, facts) where id = ?1", [caseId, JSON.stringify(changes), facts && JSON.stringify(facts)]],
    [LOG, [caseId, "compare", "Comparer", `This recall changed since case ${r.earlier}: ${changes.list.length + changes.more} line(s) differ.${changes.reason ? ` Reason was "${changes.reason[0]}", now "${changes.reason[1]}".` : ""}${done ? "" : ` Case ${r.earlier} never finished, so every delivery is checked.`}${facts ? " The AI is not needed" : ""}`]],
  ]);
  return { earlier: r.earlier, done, named, touched, codes, facts };
}

/** The code in our own records and the ones staff read on the label, one per line. */
const allCodes = (l: Line, labels: Row[]) => [l.code, labels.find((x) => x.line_id === l.id)?.code].filter(Boolean).join("\n") || undefined;

/** Picks the deliveries to check again. The others keep their earlier result, and an earlier hold the notice no longer names goes to a person. */
async function findChanged(caseId: number, facts: Facts, change: Change): Promise<Line[]> {
  const [rows, notices, labels] = await qAll([
    ["select line_id, verdict, coalesce(kept_from, case_id) origin from findings where case_id = ?1", [change.earlier]],
    ["select c.id, c.facts, v.body, v.notice_id from cases c join notice_versions v on v.id = c.version_id where c.id in (?1, ?2)", [change.earlier, caseId]],
    ["select line_id, code from labels", []],
  ]);
  // The code result under each of the two notices. Two readings of one text can differ, so it only counts when codes or dates in the text changed too.
  const codes = (l: Line) => notices.map((n) => codeCheck(allCodes(l, labels), JSON.parse(n.facts ?? "null")?.products ?? [], n.body));
  const moved = (l: Line) => change.codes && new Set(codes(l)).size > 1;
  const earlier = new Map(rows.map((r) => [r.line_id, r.verdict]));
  const mine = notices.find((n) => n.id === caseId)!;
  const found = candidates(facts, productText(mine.notice_id, mine.body), lines);
  const { again, keep, drop } = plan(
    lines,
    earlier,
    // The Reader may leave out this time what it listed last time. While the text still has the words, the delivery is asked about again.
    lines.filter((l) => found.includes(l) || (earlier.has(l.id) && change.named.includes(l.id))),
    (l) => !change.done || change.touched.includes(l.id) || moved(l),
  );
  const ids = (ls: Line[]) => JSON.stringify(ls.map((l) => l.id));
  await qAll([
    [`insert into findings (case_id, line_id, verdict, reason, quote, ask, kept_from) select ?1, line_id, verdict, reason, quote, ask, coalesce(kept_from, case_id)
      from findings where case_id = ?2 and line_id in (select value from json_each(?3)) on conflict do nothing`, [caseId, change.earlier, ids(keep)]],
    ["update findings set verdict = 'check', reason = ?3, ask = ?4, kept_from = ?1 where case_id = ?1 and line_id in (select value from json_each(?2)) and kept_from is not null", [caseId, ids(drop), GONE, RELEASE]],
    [LOG, [caseId, "shortlist", "Matcher", `${again.length} of ${lines.length} deliveries need a check, ${keep.length} kept from the earlier case, ${drop.length} no longer named`]],
    ...keep.map((l): [string, unknown[]] => {
      const r = rows.find((x) => x.line_id === l.id)!;
      return [LOG, [caseId, `keep:${l.id}`, "Rules", `${l.brand} ${l.name}: ${r.verdict}, kept from case ${r.origin}. The change does not touch it`]];
    }),
    ...drop.map((l): [string, unknown[]] => [LOG, [caseId, `drop:${l.id}`, "Rules", `${l.brand} ${l.name}: check. It was held or being checked, and the changed notice no longer names it`]]),
  ]);
  return again;
}

const GONE = "The changed notice no longer names this. The quote is from the earlier notice";

async function readNotice(caseId: number, attempt: number): Promise<Facts> {
  const [row] = await q("select v.body from cases c join notice_versions v on v.id = c.version_id where c.id = ?1", [caseId]);
  const a = await read(row.body);
  if (!a.data.products.length) throw new Error("No product could be confirmed in the notice");
  await q("update cases set facts = ?2 where id = ?1", [caseId, JSON.stringify(a.data)]);
  await log(caseId, "read", "Reader", `Found ${a.data.products.length} recalled product(s). ${a.data.hazard}`, a.provider, a.ms, attempt);
  return a.data;
}

async function findCandidates(caseId: number, facts: Facts): Promise<Line[]> {
  const [r] = await q("select v.notice_id, v.body from cases c join notice_versions v on v.id = c.version_id where c.id = ?1", [caseId]);
  const found = candidates(facts, productText(r.notice_id, r.body), lines);
  await log(caseId, "shortlist", "Matcher", `${found.length} of ${lines.length} deliveries share a brand or product word`);
  return found;
}

async function judgeLine(caseId: number, facts: Facts, line: Line, attempt: number): Promise<Opinion> {
  const a = await judge(facts, line);
  await log(caseId, `judge:${line.id}`, "Judge", `${line.brand} ${line.name}: ${a.data.decision}. ${a.data.reason}`, a.provider, a.ms, attempt);
  return a.data;
}

async function challengeLine(caseId: number, facts: Facts, line: Line, first: Opinion, attempt: number): Promise<Opinion> {
  const [row] = await q("select v.body from cases c join notice_versions v on v.id = c.version_id where c.id = ?1", [caseId]);
  const a = await challenge(facts, line, first, row.body);
  await log(caseId, `challenge:${line.id}`, "Challenger", `${line.brand} ${line.name}: ${a.data.decision}. ${a.data.reason}`, a.provider, a.ms, attempt);
  return a.data;
}

async function saveFinding(caseId: number, facts: Facts, line: Line, first: Opinion, second: Opinion) {
  // The notice itself, the code staff may already have read on this delivery's label, and the result in the case this one reopens.
  const [row] = await q(
    `select v.body, l.code, l.confirmed, was.verdict before from cases c join notice_versions v on v.id = c.version_id
     left join labels l on l.line_id = ?2 left join findings was on was.case_id = c.reopens and was.line_id = ?2 where c.id = ?1`,
    [caseId, line.id],
  );
  const label = row.code ? { code: row.code, confirmed: row.confirmed === 1 } : null;
  const now = settle(first.decision, second.decision, line, label, facts.products, row.body);
  const { verdict, ask } = keepHold(now, row.before ?? undefined);
  const near = closest(line, facts.products);
  const evidence = near?.printed && near.printed.length <= 200 ? near.printed : (near?.quote ?? "");
  // One row per delivery and case, so a replayed step cannot place a second hold. Only a row copied from the earlier case is replaced.
  const [, [saved]] = await qAll([
    [`insert into findings (case_id, line_id, verdict, reason, quote, ask) select ?1,?2,?3,?4,?5,?6
      where coalesce((select code || confirmed from labels where line_id = ?2), '') = ?7 on conflict (case_id, line_id) do update
      set verdict = excluded.verdict, reason = excluded.reason, quote = excluded.quote, ask = excluded.ask, kept_from = null where findings.kept_from is not null`,
      [caseId, line.id, verdict, now.why || first.reason, evidence, ask, row.code ? row.code + row.confirmed : ""]],
    ["select 1 from findings where case_id = ?1 and line_id = ?2 and kept_from is null", [caseId, line.id]],
  ]);
  if (!saved) throw new Error("The code on this label was changed a moment ago"); // the step runs again with the new code
  await log(caseId, `decide:${line.id}`, "Rules", `${line.brand} ${line.name}: ${verdict} (code ${now.code}${row.before ? `, was ${row.before}` : ""})`);
}

const UNREAD = "No AI could finish this notice. The name of this delivery resembles a line in it";

async function finish(caseId: number, status: "done" | "failed", error: string | null) {
  await qAll([
    // A stopped run still tells people which deliveries to look at, found without AI. A later run may replace these (kept_from), and one that finishes removes the rest.
    ...(status === "failed" ? await byWordsAlone(caseId) : [["delete from findings where case_id = ?1 and reason = ?2", [caseId, UNREAD]] as [string, unknown[]]]),
    // Last guard, also for an earlier case that was still running when this one began: a hold or check in the earlier case is never "no match" here.
    [`insert into findings (case_id, line_id, verdict, reason, quote, ask, kept_from)
      select c.id, f.line_id, 'check', ?2, f.quote, ?3, c.id from cases c join findings f on f.case_id = c.reopens
      where ?1 in (c.id, c.reopens) and f.verdict <> 'no_match'
      on conflict (case_id, line_id) do update set verdict = 'check', ask = excluded.ask where findings.verdict = 'no_match'`, [caseId, GONE, RELEASE]],
    ["update cases set status = ?2, error = ?3, finished_at = datetime('now') where id = ?1 and status = 'open'", [caseId, status, error]],
  ]);
}

async function byWordsAlone(caseId: number): Promise<[string, unknown[]][]> {
  const [r] = await q("select v.notice_id, v.body from cases c join notice_versions v on v.id = c.version_id where c.id = ?1", [caseId]);
  return byWords(productText(r.notice_id, r.body), lines).map(({ line, quote }) => [
    "insert into findings (case_id, line_id, verdict, reason, quote, ask, kept_from) values (?1,?2,'check',?3,?4,'Compare this label with the notice',?1) on conflict do nothing",
    [caseId, line.id, UNREAD, quote],
  ]);
}
