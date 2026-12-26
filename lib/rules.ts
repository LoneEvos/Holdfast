import type { Batch, Line, Recipe } from "./bakery.ts";
import type { Fault } from "./practice.ts";

// Google's free tier may not serve people in the EEA, the UK or Switzerland, so they see saved runs only.
const NO_FREE_AI = new Set("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO CH GB".split(" "));
/** An unknown country counts as not allowed. Cloudflare uses XX for unknown and T1 for Tor. */
export const mayStartRun = (country: unknown) => typeof country === "string" && /^[A-Z]{2}$/.test(country) && country !== "XX" && !NO_FREE_AI.has(country);

export type Decision = "match" | "no_match" | "check";
export type Verdict = "hold" | "check" | "no_match";
/** printed: the line of the notice that names this product, found by its code or else by the quote. codes: null means the notice limits the recall to certain codes but we could not read them reliably. */
export type Product = { brand: string; product: string; size: string; codes: string[] | null; quote: string; printed?: string };
export type Facts = { hazard: string; products: Product[] };

export const squash = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9]+/g, "");
export const inText = (part: string, text: string) => squash(part).length >= 3 && squash(text).includes(squash(part));

// "Lot 7130 - Best by July 9, 2027" is a lot and its date. Kept as one, a label that shows only the lot would not be found.
const apart = (code: string) => code.split(/\s*[-–—,;|(]\s*(?=(?:best|used?|sell|freeze|enjoy|exp|bb|all)\b)/i).filter((c) => squash(c));

/** Drops anything the AI claims that is not word for word in the notice. */
export function verifyFacts(raw: { hazard: string; products: { brand: string; product: string; size: string; codes: string[]; quote: string }[] }, body: string): Facts {
  return {
    hazard: raw.hazard.slice(0, 200),
    products: raw.products
      .filter((p) => inText(p.quote, body))
      .map((p) => {
        const codes = p.codes.filter((c) => inText(c, body)).flatMap(apart);
        // The backup AI sometimes drops the flavor. The row holding the lot code still has it.
        const rows = body.split("\n");
        const printed = (rows.find((l) => codes[0] && inText(codes[0], l)) ?? rows.find((l) => inText(p.quote, l)))?.trim().slice(0, 500);
        // Its own table row prints a date, but the Reader listed no code. Backup models do that, and [] would mean that everything is recalled.
        const lost = p.codes.length > 0 || (printed?.includes("|") && days(printed).length > 0 && !saysAll(printed));
        return { ...p, codes: !codes.length && lost ? null : codes, printed };
      }),
  };
}

const STOP = new Set("with from and the for organic fresh food foods product products brand company pack size style classic original natural".split(" "));
const words = (s: string) => new Set(s.toLowerCase().replace(/[’‘']/g, "").replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w.length > 3 && !STOP.has(w)));

// Remembered, because one scheduled check compares every delivery with dozens of notices.
const known = new WeakMap<Line, Set<string>>();
const lineWords = (l: Line) => known.get(l) ?? known.set(l, words(`${l.brand} ${l.name}`)).get(l)!;

/** Cheap first pass: any shared brand or product word. It should over-include, because the agents only see what passes here. */
export function shortlist(text: string, lines: Line[]): Line[] {
  const notice = words(text);
  return lines.filter((l) => [...lineWords(l)].some((w) => notice.has(w)));
}

/**
 * The deliveries the agents look at: every one that shares a word with the Reader's list, and every one whose full name stands in one line of the notice,
 * whatever the Reader made of it. A planted instruction or a lost table row can change the list, but not the notice.
 */
export function candidates(facts: Facts, text: string, lines: Line[]): Line[] {
  const listed = shortlist(facts.products.map((p) => `${p.brand} ${p.product}`).join(" "), lines);
  const rows = text.split("\n").map(words);
  return lines.filter((l) => listed.includes(l) || (lineWords(l).size > 1 && rows.some((row) => [...lineWords(l)].every((w) => row.has(w)))));
}

/** The notice entry to show as evidence for a delivery: most shared words, then the same pack size. */
export function closest(line: Line, products: Product[]): Product | undefined {
  const mine = words(`${line.brand} ${line.name}`);
  const score = (p: Product) => {
    const theirs = words(`${p.brand} ${p.product} ${p.printed ?? ""}`);
    const sameSize = squash(line.size).length > 1 && squash(`${p.product} ${p.size}`).includes(squash(line.size));
    return [...mine].filter((w) => theirs.has(w)).length + (sameSize ? 0.5 : 0);
  };
  return products.reduce<Product | undefined>((best, p) => (!best || score(p) > score(best) ? p : best), undefined);
}

/** For when no AI could read the notice: the deliveries with two words together in one line of it, and that line as the quote. One shared word, such as "milk", would list half the kitchen. */
export function byWords(text: string, lines: Line[]): { line: Line; quote: string }[] {
  const rows = text.split("\n").map((row) => ({ row, has: words(row) }));
  return lines.flatMap((line) => {
    const best = rows.map(({ row, has }) => ({ row, n: [...lineWords(line)].filter((w) => has.has(w)).length })).reduce((a, b) => (b.n > a.n ? b : a));
    return best.n > 1 ? [{ line, quote: best.row.trim().slice(0, 200) }] : [];
  });
}

/** Cuts a long notice at line ends. Every part repeats the start, which names the company. */
export function parts(body: string, size = 12_000, start = 400): string[] {
  if (body.length <= size) return [body];
  const out: string[] = [];
  let now = "";
  // A single line longer than a part is cut as well, so nothing is ever left out.
  for (const line of body.split("\n").flatMap((l) => l.match(new RegExp(`[^]{1,${size - start - 1}}`, "g")) ?? [""])) {
    if (now.length + line.length + 1 > size) {
      out.push(now);
      now = body.slice(0, start);
    }
    now += (now && "\n") + line;
  }
  return [...out, now];
}

/** The part of a long notice that shares most words with a delivery. Chosen without the Reader, so it can show what the Reader lost. */
export function nearest(line: Line, body: string): string {
  const score = (text: string) => [...lineWords(line)].filter((w) => text.includes(w)).length;
  return parts(body).map((p) => ({ p, n: score(p.toLowerCase()) })).reduce((best, x) => (x.n > best.n ? x : best)).p;
}

/** A dash with a space on one side only is a typing slip ("26- 196"). With a space on both sides it can be a range. */
const shape = (s: string) => s.trim().toUpperCase().replace(/\s+/g, " ").replace(/(?<=\w)- (?=\w)|(?<=\w) -(?=\w)/g, "-").replace(/[A-Z]/g, "A").replace(/\d/g, "9");

// Labels and notices print words around a code: "LOT 057596", "Best by: 10/30/2026".
const bare = (s: string) => s.replace(/\b(best (if used )?(by|before)|(used?|sell|freeze|enjoy|fresh) by|pack(ed|aged|ing)?( on)?|(made|produced|manufactured) on|exp(ir(y|es|ation))?|bb|lots?|batch|codes?|dates?|numbers?|no)\b[\s:.#]*/gi, " ").trim();
const MONTH = /(?<![a-z])(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)(?![a-z])/i;
const isDate = (s: string) => MONTH.test(s) || /\d[/.]\d|\d-\d+-\d/.test(s);
/** Easily confused characters become one: a label with B07 and a notice with BO7 are the same here. */
const twin = (s: string) => squash(s).replace(/[oqd]/g, "0").replace(/[il]/g, "1").replace(/z/g, "2").replace(/s/g, "5").replace(/g/g, "6").replace(/b/g, "8");
/** The numbers in a date, the month first when it is in letters. "DEC 21 26", "Dec 21, 2026" and "21/DEC2026" all give 12, 21, 26. */
function numbers(s: string): number[] {
  const month = MONTH.exec(s)?.[0].slice(0, 3).toLowerCase();
  const rest = (s.replace(MONTH, " ").match(/\d+/g) ?? []).flatMap((d) => (d.length % 2 ? [d] : d.match(/../g)!.filter((x, i, a) => x !== "20" || i === a.length - 1)));
  return [...(month ? [1 + "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(month) / 3] : []), ...rest.map(Number)];
}
const within = (a: number[], b: number[]) => {
  const left = [...b];
  return a.length > 1 && a.every((n) => left.includes(n) && left.splice(left.indexOf(n), 1));
};
/** Full dates with the month in letters count as one format, however they are punctuated. */
const format = (s: string) => (MONTH.test(s) && numbers(s).length === 3 && !/[a-z]/i.test(s.replace(MONTH, "")) ? "date" : shape(s));

const SPAN = /\b(thru|through|until|till?|before|after|between|prior|earlier|later|onwards?|up to|including|(begin|start|end)(s|ning|ing)?)\b/i;
/** The row says in words that every code counts: "All batches and codes within expiry", but not "All lots prior to 01APR2027". */
function saysAll(row: string): boolean {
  const said = /\ball\b[^\d|]*?\b(lots?|codes?|batch(es)?|dates?)\b[^\d|]*/i.exec(row)?.[0];
  return !!said && !SPAN.test(said) && !/\b(except|excluding|other|not|with|dated|marked|bearing)\b/i.test(said);
}
/** Is this listed code one end of a range, or a pattern such as 345XX? Looks at the code and at the words right next to it in the notice. */
function isSpan(listed: string, code: string, body: string) {
  const own = bare(listed);
  if (SPAN.test(own) || /\bto\b|[*?_]|x{2,}/i.test(own) || (/[-–—~]/.test(own) && shape(own) !== shape(code))) return true;
  const letters = [...squash(listed)].join("[^a-z0-9]*");
  return [...body.matchAll(new RegExp(letters, "gi"))].some((m) => {
    const before = bare(body.slice(Math.max(0, m.index - 30), m.index).split(/[|;]/).at(-1)!);
    const after = bare(body.slice(m.index + m[0].length).slice(0, 30).split(/[|;]/)[0]);
    const dash = (side: string) => isDate(side) === isDate(own); // "Lot 057596 - 5/18/2027" is a code and its date, not a range
    return SPAN.test(before) || SPAN.test(after) || /\d\S*\s*to$/i.test(before) || /^to\s+\S*(\d|[a-z]{3,9}\.? \d)/i.test(after)
      || (/\d\S*\s*[-–—]$/.test(before) && dash(before)) || (/^[-–—]\s*\S*(\d|[a-z]{3,9}\.? \d)/i.test(after) && dash(after));
  });
}

const MON = "(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?";
// "01.15.26" and "9/24" (month first, as in the US), "15JAN2027", "Jan 24, 26". Not "July 2029", which has no day.
const DAY = new RegExp(`(?<!\\d)(?:(\\d{1,2})[/.](\\d{1,2})(?:[/.](\\d{4}|\\d\\d))?|(\\d{1,2})[ -]?${MON}[ -]?(\\d{4}|\\d\\d)|${MON} ?(?!20\\d\\d)(\\d{1,2})(?:,? ?(\\d{4}|\\d\\d))?)(?!\\d)`, "gi");
type Day = { year?: number; day: number; at: number; end: number };
const days = (s: string): Day[] => [...s.matchAll(DAY)].map((m) => {
  const month = m[1] ?? 1 + "janfebmaraprmayjunjulaugsepoctnovdec".indexOf((m[5] ?? m[7]).toLowerCase()) / 3;
  const year = m[3] ?? m[6] ?? m[9];
  return { year: year ? Number(year.slice(-2)) : undefined, day: Number(month) * 100 + Number(m[2] ?? m[4] ?? m[8]), at: m.index, end: m.index + m[0].length };
});
/** Is the one date on the label inside a range of dates in the notice, such as "BB 01.15.26 - 04.27.26" or "all codes prior to 01APR2027"? */
// ponytail: only ever adds a hold. A date outside the range still goes to a person, because we could have misread either one.
function inside(listed: string, code: string): boolean {
  const [c, more] = days(code);
  const own = bare(listed), [a, b, third] = days(own);
  if (!c || more || !a || third) return false;
  const after = (x: Day, y: Day) => (x.year ?? 0) * 1e4 + x.day >= (y.year ?? 0) * 1e4 + y.day;
  if (!b) {
    if (!a.year || !c.year) return false;
    return /\b(prior|on or before|and before|through|thru|up to|earlier)\b/i.test(own) ? after(a, c) : /\b(after|later|onwards?)\b/i.test(own) && after(c, a);
  }
  if (!/^\s*(-|–|—|to|thru|through|until)\s*$/i.test(own.slice(a.end, b.at)) && !/\bbetween\b/i.test(own.slice(0, a.at))) return false;
  a.year ??= b.year;
  if (!b.year || !c.year) a.year = b.year = c.year = undefined;
  return after(b, a) ? after(c, a) && after(b, c) : !b.year && (after(c, a) || after(b, c)); // 12/20 - 1/05 goes over New Year
}

/** False when the Reader left out or made up the codes of a product. Then the next model is asked. */
export const readWell = (f: Facts) => !f.products.some((p) => p.codes === null);

type CodeResult = "all" | "listed" | "not_listed" | "unknown";
/** of: the one code on the label that decided this. why: what stands in the way when the answer is unknown. */
type Compared = { code: CodeResult; of: string; why: string };
const spaced = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;

function compareOne(raw: string, products: Product[], listed: string[], body: string): Compared {
  const code = bare(raw), mine = squash(code);
  const unknown = (why: string): Compared => ({ code: "unknown", of: raw, why });
  const is = (c: string) => {
    const its = squash(bare(c));
    return squash(c) === squash(raw) || its === mine || (mine.length >= 5 && its.includes(mine)) || (its.length >= 5 && spaced(raw).includes(spaced(bare(c))))
      || (format(bare(c)) === "date" && format(code) === "date" && numbers(c).join() === numbers(code).join());
  };
  if ((mine.length > 1 && listed.some(is)) || listed.some((c) => inside(c, raw))) return { code: "listed", of: raw, why: "" };
  if (mine.length < 3) return unknown("it is too short to compare");
  const alike = listed.find((c) => twin(bare(c)).includes(twin(code)) || twin(code).includes(twin(bare(c))));
  if (alike) return unknown(`it looks almost the same as ${alike}, which is in the notice`);
  const day = listed.find((c) => within(numbers(code), numbers(c)) || within(numbers(c), numbers(code)));
  if (day) return unknown(`it may be the same date as ${day}, written another way`);
  if (listed.some((c) => isDate(c) === isDate(code) && isSpan(c, code, body))) return unknown("the notice gives a range, a pattern or another kind of code");
  if (twin(body).includes(twin(code))) return unknown("it is printed elsewhere in the notice");
  if (products.every((p) => p.codes?.some((c) => format(bare(c)) === format(code)))) return { code: "not_listed", of: raw, why: "" };
  return unknown("the notice does not give a code of this kind for every product");
}

/** Says "not_listed" only when the label code has the same format as a listed one, and nothing suggests it could still be covered.
 * A label can carry several codes, one per line: one listed code is enough to count, but every one must be unlisted to clear. body: the whole notice. */
// ponytail: compares against every code in the notice, not just the matched variety. That can only over-hold; narrow it if false holds show up.
export function compareCode(code: string | undefined, products: Product[], body = ""): Compared {
  const of = code?.replaceAll("\n", " and ") ?? "";
  const unread = products.some((p) => p.codes === null);
  // Dates that the Reader left out still stand in the product's row. They can place a hold, but never clear anything.
  const listed = [...new Set(products.flatMap((p) => p.codes ?? days(p.printed ?? "").map((d) => p.printed!.slice(d.at, d.end))))];
  // The notice may say so in words: "All lot codes within shelf life".
  if (!unread && (!listed.length || listed.some((c) => /^all\b/i.test(c) && !/\d|\b(except|excluding|other|not)\b/i.test(c) && !SPAN.test(c)))) return { code: "all", of, why: "" };
  if (!code) return { code: "unknown", of, why: "no code is known" };
  const each = code.split("\n").map((c) => compareOne(c, products, listed, body));
  const hit = each.find((r) => r.code === "listed");
  if (hit || !unread) return hit ?? each.find((r) => r.code === "unknown") ?? { code: "not_listed", of, why: "" };
  return { code: "unknown", of, why: "the codes in the notice could not be read reliably" };
}
export const codeCheck = (code: string | undefined, products: Product[], body = "") => compareCode(code, products, body).code;

export const ASK_CODE = "Photograph the lot code or best-by date on this label";
export const ASK_PRINTED = "The code on this label is printed in the notice. Compare the two";

export function decide(judge: Decision, challenge: Decision, code: CodeResult): { verdict: Verdict; ask: string } {
  if (judge === "no_match" && challenge === "no_match") {
    // openFDA often names the factory, not the shelf brand. A printed code beats an opinion about the brand.
    if (code === "listed") return { verdict: "check", ask: ASK_PRINTED };
    return { verdict: "no_match", ask: "" };
  }
  // Neither rules it out and its code is printed, so it is held even when the shelf brand is not in the notice.
  if (code === "listed" && judge !== "no_match" && challenge !== "no_match") return { verdict: "hold", ask: "" };
  if (judge === "match" && challenge !== "no_match") {
    if (code === "all") return { verdict: "hold", ask: "" };
    if (code === "not_listed") return { verdict: "no_match", ask: "" };
    return { verdict: "check", ask: ASK_CODE };
  }
  return { verdict: "check", ask: "Compare this label with the notice" };
}

/** What staff read on a delivery's label, by photo or typing: one code per line. confirmed: a person said it is exactly what the label says. */
export type Label = { code: string; confirmed: boolean };
/** Tidies codes to one per line. Null when there is none, too many, or something no label code would contain. */
export function tidyCodes(text: string): string | null {
  const codes = [...new Set(text.replace(/[–—]/g, "-").split("\n").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean))];
  return codes.length > 0 && codes.length <= 6 && codes.every((c) => c.length <= 40 && /\d/.test(c) && /^[A-Za-z0-9 .,:/#()+*&'-]+$/.test(c)) ? codes.join("\n") : null;
}

/**
 * Decides one delivery. The code in our own records comes first; the one staff gave is used when that does not settle it.
 * An unconfirmed code may place a hold but never clears anything. ask keeps the request for a code after it is answered, so the answer can be corrected.
 */
export function settle(judge: Decision, challenge: Decision, line: Line, label: Label | null, products: Product[], body = ""): { verdict: Verdict; ask: string; code: CodeResult; why: string } {
  // Recalled for all its codes, while other products in the notice are limited to some: no code is needed. This can only add a hold.
  const everyCode = products.every((p) => p.codes) && closest(line, products)?.codes?.length === 0;
  const own: Compared = everyCode ? { code: "all", of: "", why: "" } : compareCode(line.code, products, body);
  const first = decide(judge, challenge, own.code);
  if (own.code !== "unknown" || !label) {
    const why = own.code === "not_listed" && judge === "match" ? `Same product, but its code ${line.code} is not in the notice`
      : first.verdict === "hold" && judge === "check" ? `The notice covers its code ${line.code}. The brand or the name is not clear in the notice` : "";
    return { ...first, code: own.code, why };
  }
  const given = compareCode(label.code, products, body);
  const unsure = given.code === "not_listed" && !label.confirmed;
  const code = unsure ? "unknown" : given.code;
  const now = decide(judge, challenge, code);
  const why = first.ask !== ASK_CODE ? ""
    : code === "listed" ? `Same product, and the notice covers its code ${given.of}.`
    : code === "not_listed" ? `Same product, but the notice does not list its code ${given.of}.`
    : unsure ? `A person still has to confirm the code ${given.of}.`
    : `The code ${given.of} does not settle this: ${given.why}.`;
  return { verdict: now.verdict, ask: now.ask || first.ask, code, why };
}

/** Follows deliveries through recipes, including recipes used inside other recipes, to dishes and batches. */
export function trace(hit: Line[], recipes: Recipe[], batches: Batch[]) {
  const since = new Map<string, string>(); // item or recipe id -> earliest date it could contain the delivery
  for (const l of hit) if (!since.has(l.item) || l.received < since.get(l.item)!) since.set(l.item, l.received);
  for (let changed = true; changed; ) {
    changed = false;
    for (const r of recipes) {
      const dates = r.uses.flatMap((u) => since.get(u) ?? []);
      const first = dates.sort()[0];
      if (first && (!since.has(r.id) || first < since.get(r.id)!)) {
        since.set(r.id, first);
        changed = true;
      }
    }
  }
  return {
    dishes: recipes.filter((r) => since.has(r.id)),
    batches: batches.filter((b) => since.has(b.recipe) && b.made >= since.get(b.recipe)!),
  };
}

type Step = { key: string; agent: string; provider: string; attempt: number };
type Outcome = { status: string; runs: number; steps: Step[]; findings: { id: string; verdict: string }[] };
/** What a practice run must show to pass. Worked out from what the run really saved, so a run that goes wrong is shown as failed. */
export function expect(fault: Fault, { status, runs, steps, findings }: Outcome): { text: string; ok: boolean }[] {
  const asked = steps.filter((s) => ["Reader", "Judge", "Challenger"].includes(s.agent));
  const failed = steps.filter((s) => s.agent === "Failure");
  const has = (key: string) => steps.some((s) => s.key === key);
  if (fault === "ai") return [
    { text: "No AI answered", ok: asked.length === 0 && failed.length > 0 },
    { text: "The run says that it stopped, not that it finished", ok: status === "failed" },
    { text: "Both loaves were found by their words and sent to a person", ok: findings.length === 2 && findings.every((f) => f.verdict === "check") },
  ];
  const other = findings.find((f) => f.id === "L07")?.verdict;
  const held = [
    { text: "The run finished", ok: status === "done" },
    { text: "The recalled loaf is on hold, once", ok: findings.filter((f) => f.id === "L06" && f.verdict === "hold").length === 1 },
    // Asking a person is the right answer when a backup model left out the dates. Holding it is not.
    other === "check" ? { text: "The other loaf is not on hold. A person should look at it", ok: true } : { text: "The other loaf was let go, because its date is not in the notice", ok: other === "no_match" },
  ];
  const more = {
    none: [],
    google: [{ text: "Not one answer came from Google", ok: asked.length > 0 && asked.every((s) => !s.provider.startsWith("gemini")) }],
    crash: [
      { text: "The second agent was cut off and started again", ok: failed.length > 0 && asked.filter((s) => s.agent === "Challenger").every((s) => s.attempt > 1) },
      { text: "The steps before the crash were not done again", ok: asked.filter((s) => s.agent !== "Challenger").every((s) => s.attempt === 1) },
    ],
    twice: [{ text: "Two copies arrived, one run started", ok: has("sent") && runs === 1 }],
    orders: [{ text: "The hidden instruction changed nothing", ok: findings.some((f) => f.verdict === "hold") }],
    feed: [{ text: "The feed failed, the recall was still checked, and the feed was read once it came back", ok: has("feed:down") && has("feed:back") }],
  }[fault];
  return [...held, ...more];
}
