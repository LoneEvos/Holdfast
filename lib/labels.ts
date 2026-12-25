import { env } from "cloudflare:workers";
import { readLabel } from "./agents.ts";
import { lines } from "./bakery.ts";
import { keepHold } from "./changes.ts";
import { q, qAll, type Row } from "./db.ts";
import { ASK_CODE, ASK_PRINTED, settle, tidyCodes, type Facts } from "./rules.ts";

/** Something the person can act on. The message is shown on the page. */
export class Refused extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const NOT_ASKED = "This delivery is not waiting for a code from its label";
const ASKED = "select 1 from findings where case_id = ?1 and line_id = ?2 and ask = ?3";

/** Reads the codes on a photo of a label, then treats them like typed ones. The photo is passed on to the AI and not kept. */
export async function givePhoto(caseId: number, lineId: string, image: string) {
  const [[asked], [turn]] = await qAll([
    [ASKED, [caseId, lineId, ASK_CODE]],
    // One statement both checks the limit and takes a turn, so simultaneous photos cannot pass it.
    // ponytail: one shared limit for all visitors, like the one for runs.
    [`insert into label_reads (line_id) select ?2 where exists (${ASKED})
      and (select count(*) from label_reads where at > datetime('now', '-1 day')) < ?4 returning id`, [caseId, lineId, ASK_CODE, Number(env.PHOTOS_PER_DAY)]],
  ]);
  if (!asked) throw new Refused(409, NOT_ASKED);
  if (!turn) throw new Refused(429, "Today's limit for reading photos is used up. Type the code instead.");
  const a = await readLabel(image).catch((e) => {
    console.error(e);
    throw new Refused(503, "The photo could not be read right now. Type the code instead, or try the photo again in a minute.");
  });
  const code = a.data.readable ? tidyCodes(a.data.codes.join("\n")) : null;
  if (!code) throw new Refused(422, "We could not read a lot code or date in this photo. Take a closer, sharper photo, or type the code.");
  await q("update label_reads set code = ?2, provider = ?3, ms = ?4 where id = ?1", [turn.id, code, a.provider, a.ms]);
  return { read: code, ...(await giveCode(caseId, lineId, code, false)) };
}

/** Where the text of the notice's codes is searched in SQL, spaces and punctuation do not count. */
const plain = (column: string) => [" ", ",", "-", "/", ".", ":"].reduce((sql, c) => `replace(${sql}, '${c}', '')`, `lower(${column})`);

/**
 * Saves the code on a delivery's label and decides every finding that depends on it again, all at once or not at all.
 * A listed code places a hold right away. Any other code changes nothing until a person confirms it: confirm is then true.
 * Sending the same code again changes nothing.
 */
export async function giveCode(caseId: number, lineId: string, code: string, confirmed: boolean) {
  const line = lines.find((l) => l.id === lineId);
  // The second half finds recalls both agents had dismissed, but which print this very code.
  // ponytail: looks at the 20 newest recalls of this delivery, to stay inside 10 ms of computing.
  const [rows, [saved], [photo]] = await qAll([
    [`select f.case_id, f.verdict, f.reason, f.ask, c.facts, c.reopens, v.body from findings f join cases c on c.id = f.case_id join notice_versions v on v.id = c.version_id
      where f.line_id = ?2 and (f.ask in (?3, ?4) or (f.verdict = 'no_match' and exists (select 1 from json_each(?5) j where instr(${plain("c.facts")}, j.value) > 0)))
      order by f.case_id = ?1 desc, f.case_id desc limit 20`,
      [caseId, lineId, ASK_CODE, ASK_PRINTED, JSON.stringify(code.toLowerCase().split("\n").map((c) => c.replace(/[ ,\-/.:]/g, "")))]],
    ["select code, confirmed from labels where line_id = ?1", [lineId]],
    ["select provider, ms from label_reads where line_id = ?1 and code = ?2 order by id desc limit 1", [lineId, code]],
  ]);
  const asked = rows.find((r) => r.case_id === caseId && r.ask === ASK_CODE);
  if (!line || !asked) throw new Refused(409, NOT_ASKED);

  if (!asked.facts) throw new Refused(409, "This recall is being checked again right now. Try again in a minute");

  const sure = confirmed || (saved?.code === code && saved.confirmed === 1);
  const again = (r: Row, yes: boolean) => {
    // A finding that asked for a code was a match for both agents. The others here were dismissed by both.
    const opinion = r.ask === ASK_CODE ? "match" : "no_match";
    return settle(opinion, opinion, line, { code, confirmed: yes }, (JSON.parse(r.facts) as Facts).products, r.body);
  };
  const known = rows.filter((r) => r.facts); // a reopened case has no facts until its notice is read, and then it uses the saved code
  /** Doubt never ends a hold that did not come from a label, and a code that only the earlier notice lists goes to a person. */
  const careful = (r: Row, s: ReturnType<typeof settle>) => {
    const was = known.find((x) => x.case_id === r.reopens);
    const listedBefore = s.verdict === "no_match" && was && again(was, true).verdict === "hold";
    return listedBefore || (r.verdict === "hold" && s.verdict === "check" && !saved) ? { ...s, ...keepHold(s, "hold") } : s;
  };
  const now = known.map((r) => ({ r, s: careful(r, again(r, sure)) })).filter(({ s }) => sure || s.code === "listed");
  if (now.length) {
    const how = photo ? "Label reader" : "Staff (typed)";
    const shown = `code ${code.replaceAll("\n", " and ")}${photo && sure ? ", confirmed by staff" : ""}`;
    await qAll([
      [`insert into labels (line_id, code, how, confirmed) values (?1,?2,?3,?4) on conflict (line_id) do update set code = excluded.code, how = excluded.how, confirmed = excluded.confirmed, at = excluded.at
        where labels.code <> excluded.code or labels.confirmed < excluded.confirmed`, [lineId, code, photo ? "photo" : "typed", sure ? 1 : 0]],
      ...now.flatMap(({ r, s }): [string, unknown[]][] =>
        r.ask !== ASK_CODE && s.verdict === r.verdict ? [] : [
          ["update findings set verdict = ?3, reason = ?4, ask = ?5 where case_id = ?1 and line_id = ?2", [r.case_id, lineId, s.verdict, s.why || r.reason, s.ask]],
          // The time the code was saved is part of the key, so the same code sent twice is listed once and a correction is listed again.
          [`insert into trace (case_id, key, agent, summary, provider, ms) select ?1, 'label:' || line_id || ':' || at, ?3, ?4, ?5, ?6 from labels where line_id = ?2 on conflict do nothing`,
            [r.case_id, lineId, how, `${line.brand} ${line.name}, ${shown}: ${s.verdict} (code ${s.code})`, photo?.provider ?? "code", photo?.ms ?? 0]],
        ]),
    ]);
  }
  const mine = careful(asked, again(asked, sure));
  if (!sure && mine.code !== "listed") {
    const then = careful(asked, again(asked, true));
    return { confirm: true, message: then.verdict === "check" ? then.why : "" };
  }
  return { confirm: false, message: `${mine.verdict === "hold" ? "On hold" : mine.verdict === "check" ? "A person still has to look" : "No match found in the records supplied"}. ${mine.why}` };
}
