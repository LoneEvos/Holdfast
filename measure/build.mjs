// Builds dev.json and heldout.json from picks.mjs, and marks in reading.json which announcements they use.
//   node measure/build.mjs
// openFDA recalls are read from the API by event id and turned into notices by the app itself. FDA announcements come from reading.json.
import { readFileSync, writeFileSync } from "node:fs";
import { toNotices } from "../lib/openfda.ts";
import { dev, heldout, usedBefore } from "./picks.mjs";

const at = (name) => new URL(name, import.meta.url);
const reading = JSON.parse(readFileSync(at("reading.json"), "utf8"));
const problems = [];
const must = (ok, what) => ok || problems.push(what);

const events = [...Object.keys(dev), ...Object.keys(heldout)].filter((k) => k.startsWith("openfda-")).map((k) => k.slice(8));
const records = [];
for (let i = 0; i < events.length; i += 20) {
  const r = await fetch(`https://api.fda.gov/food/enforcement.json?search=event_id:(${events.slice(i, i + 20).join("+OR+")})&limit=1000`);
  if (!r.ok) throw new Error(`openFDA answered ${r.status}`);
  records.push(...(await r.json()).results);
}
const notices = new Map(toNotices(records).map((n) => [n.id, n]));
for (const r of reading) notices.set(r.notice, { id: r.notice, title: r.title, company: r.company, source: "FDA announcement", body: r.body });

const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const loose = (digits) => new RegExp(`(?<!\\d)0*[ -]*${[...digits].join("[ -]*")}`);
// Some notices leave out the last digit of a barcode, which is only a check digit.
const printsBarcode = (body, code) => loose(code.replace(/^0+/, "")).test(body) || loose(code.replace(/^0+/, "").slice(0, -1)).test(body);
const shape = (code) => new RegExp(code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[A-Z]/g, "[A-Z]").replace(/[a-z]/g, "[a-z]").replace(/\d/g, "\\d"));

// Always the same order for the same input, but no longer grouped by notice or answer.
function shuffled(list, seed) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    const j = Math.floor((seed / 2147483648) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function build(name, picks, prefix, seed) {
  const used = {};
  const cases = [];
  for (const [key, list] of Object.entries(picks)) {
    const n = notices.get(key);
    if (!n) throw new Error(`${key} was not found`);
    used[key] = { source: n.source, id: n.id, title: n.title, company: n.company, body: n.body };
    must(!usedBefore.includes(key), `${key} was used in an earlier test`);
    must(!/jcb flavors|rize|flowers foods|organicgirl/i.test(n.company), `${key} is a development notice`);
    must(list.length <= 3 && new Set(list.map((c) => c.kind)).size === list.length, `${key} has too many cases or two of the same kind`);
    const hasRange = list.some((c) => c.kind === "hold_range");
    for (const c of list) {
      const where = `${key} ${c.kind}`;
      const covered = c.from !== "real" && c.kind !== "same_brand_other_product";
      if (/^\d+$/.test(c.from)) must(printsBarcode(n.body, c.from), `${where}: barcode ${c.from} is not in the notice`);
      if (c.from === "notice") must((c.line.name.match(/[A-Za-z]{3,}/g) ?? []).every((w) => n.body.toLowerCase().includes(w.toLowerCase())), `${where}: the notice does not print "${c.line.name}"`);
      must(covered || c.expected === "no_match", `${where}: not covered, but expected ${c.expected}`);
      const code = c.line.code;
      must(!!code === ["hold_code", "hold_range", "other_lot"].includes(c.kind) || c.tag === "lot_shared_with_recalled_product", `${where}: code and kind do not fit`);
      if (c.kind === "hold_code") must(n.body.includes(code), `${where}: ${code} is not printed exactly like this`);
      if (c.kind === "other_lot" || c.kind === "hold_range") must(!squash(n.body).includes(squash(code)), `${where}: ${code} is printed`);
      if (c.kind === "other_lot" && !hasRange) must(shape(code).test(n.body), `${where}: ${code} does not have the format of a printed code`);
      const tags = [n.source === "openFDA" ? "openfda" : "fda_announcement", covered && (c.from === "notice" ? "name_from_notice" : "name_from_barcode"),
        c.kind === "hold_range" && "code_in_range", c.kind === "other_lot" && hasRange && "code_outside_range", c.tag].filter(Boolean);
      cases.push({ kind: c.kind, tags, notice: key, line: c.line, expected: c.expected, why: c.why });
    }
  }
  const out = { notices: used, cases: shuffled(cases, seed).map((c, i) => ({ id: `${prefix}${String(i + 1).padStart(2, "0")}`, ...c })) };
  writeFileSync(at(`${name}.json`), JSON.stringify(out, null, 1));
  const count = (f) => Object.entries(out.cases.flatMap(f).reduce((n, k) => ({ ...n, [k]: (n[k] ?? 0) + 1 }), {})).sort().map(([k, n]) => `${k} ${n}`).join(", ");
  console.log(`\n${name}: ${out.cases.length} cases, ${Object.keys(used).length} notices, ${new Set(Object.values(used).map((n) => n.company)).size} companies\n  ${count((c) => c.expected)}\n  ${count((c) => c.kind)}\n  ${count((c) => c.tags)}`);
  return out;
}

const d = build("dev", dev, "D", 2026);
const h = build("heldout", heldout, "H", 1225);
const firms = (s) => new Set(Object.values(s.notices).map((n) => squash(n.company)));
for (const f of firms(d)) must(!firms(h).has(f), `${f} is in both sets`);

for (const r of reading) {
  r.usedIn = r.notice in d.notices ? "dev" : r.notice in h.notices ? "heldout" : null;
  for (const p of r.products) for (const code of [...p.codes, ...p.ranges]) must(r.body.includes(code), `reading, ${r.notice}: ${code} is not in the text`);
}
writeFileSync(at("reading.json"), JSON.stringify(reading, null, 1));
console.log(`\nreading: ${reading.length} notices, ${reading.reduce((n, r) => n + r.products.length, 0)} products`);
if (problems.length) {
  console.error(`\nProblems:\n${problems.join("\n")}`);
  process.exitCode = 1;
}
