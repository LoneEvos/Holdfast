import assert from "node:assert/strict";
import { test } from "node:test";
import { batches, lines, recipes } from "./bakery.ts";
import { compare, describe, keepHold, place, plan, reach, RELEASE, sharedCode, type Page } from "./changes.ts";
import { feedLinks, noticeId, parseNotice, toReread, type SavedPage } from "./notice.ts";
import { productText, toNotices, type OpenFdaRecord } from "./openfda.ts";
import { ASK_CODE, ASK_PRINTED, candidates, closest, expect, byWords, readWell, codeCheck, decide, mayStartRun, nearest, parts, settle, shortlist, tidyCodes, trace, verifyFacts, type Product } from "./rules.ts";

const p = (codes: string[] | null, brand = "Rize", product = "Cookies and Cream"): Product => ({ brand, product, size: "", codes, quote: "" });
const line = (item: string) => lines.find((l) => l.item === item)!;

test("a missing or odd-format code never becomes no match", () => {
  assert.equal(codeCheck(undefined, [p(["032643"])]), "unknown");
  assert.equal(codeCheck("12/22/26", [p(["Dec 22 26"])]), "unknown");
  assert.equal(codeCheck("032643", [p(null)]), "unknown");
  assert.equal(codeCheck("032643", [p(["032643", "365110"])]), "listed");
  assert.equal(codeCheck("Jan 02 27", [p(["Dec 22 26", "Dec 23 26"])]), "not_listed");
  assert.equal(codeCheck(undefined, [p([])]), "all");
});

test("a code inside a printed range or pattern is never called unlisted", () => {
  // Codes as the Reader may copy them, the code on a label, and the words of the notice. Most wordings come from real FDA and openFDA notices.
  const cases: [string[], string, string][] = [
    [["100", "200", "305"], "150", "Lots 100 to 200 and lot 305"],
    [["100 to 200", "305"], "150", ""],
    [["100-200", "305"], "150", ""],
    [["L100", "L200"], "L150", "Codes: L100 – L200 |"],
    [["Dec 10 26", "Dec 30 26"], "Dec 20 26", "best by Dec 10 26 through Dec 30 26"],
    [["Dec 10", "Dec 30", "Jan 05 27"], "DEC 20 26", "best by Dec 10 through Dec 30, and Jan 05 27"],
    [["10/30/2026", "8/26/2027"], "11/12/2026", "Codes: Best by: 10/30/2026 to 8/26/2027"],
    [["OCT 27 2026"], "OCT 20 2026", "Codes: All dates prior to OCT 27 2026 are all recalled"],
    [["11/13/26", "12/31/26"], "12/01/26", "Codes: Fresh by Dates between 11/13/26 to 12/31/26"],
    [["10/16/27"], "09/02/27", "a.) All lot codes dated 10/16/27 and prior b.) All lot codes"],
    [["166 344 02:24 -", "166 344 03:20", "Dec 22 26"], "166 344 02:50", "Good Seed 27 oz. | 166 344 02:24 - 166 344 03:20 | Dec 22 26 |"],
    [["10/30/2026", "8/26/2027"], "11/12/2026", "Best by\n10/30/2026 to\n8/26/2027"],
    [["345"], "346", "lot codes beginning with 345"],
    [["34XX", "3501"], "3412", ""],
  ];
  for (const [codes, label, body] of cases) assert.equal(codeCheck(label, [p(codes)], body), "unknown", `${label} in ${codes}`);
  // A range of lots says nothing about a date, and a dash between a lot and its date is not a range.
  assert.equal(codeCheck("Jan 02 27", [p(["166 344 02:24 -", "166 344 03:20", "Dec 22 26"])], "| 166 344 02:24 - 166 344 03:20 | Dec 22 26 |"), "not_listed");
  assert.equal(codeCheck("057597", [p(["057596", "5/18/2027"])], "Lot 057596 - Best By 5/18/2027. This recall is limited to these codes"), "not_listed");
  assert.equal(codeCheck("057597", [p(["057596"])], "The recall is limited to lot 057596 sold in Ohio"), "not_listed");
});

test("a date inside a printed range is covered, and one outside it goes to a person", () => {
  const says = (listed: string, code: string) => codeCheck(code, [{ brand: "", product: "Cookie", size: "", codes: [listed], quote: "" }], "Codes: " + listed);
  for (const [listed, code] of [["BB 01.15.26 - 04.27.26", "03.10.26"], ["Sell By 9/24-10/01", "9/27"], ["Sell By 9/24 - 10/01", "10/01"], ["Jan 19, 26 - Feb 2, 26", "Jan 24, 26"], ["All Lot Codes including and prior to 01APR2027", "15JAN2027"],
    ["Julian Date between 157 and 184 and a Best By/Sell By date Between July 20 - August 17, 2026", "P-1950 165 Jul 28 2026"], ["12/20 - 1/05", "12/28"], ["12/20 - 1/05", "1/03"], ["08NOV2023 to 08NOV2025", "Nov 9, 2024"]]) assert.equal(says(listed, code), "listed", listed + " / " + code);
  for (const [listed, code] of [["BB 01.15.26 - 04.27.26", "07.15.26"], ["Sell By 9/24-10/01", "10/08"], ["All Lot Codes including and prior to 01APR2027", "15MAY2027"], ["12/20 - 1/05", "6/15"], ["BB 01.15.26 - 04.27.26", "July 2029"], ["BB 01.15.26 - 04.27.26", "26.28.26 - 1"]]) assert.equal(says(listed, code), "unknown", listed + " / " + code);
  // A best-before date is one date, not "everything before".
  assert.notEqual(says("BEST BEFORE 04/27/26", "03/10/26"), "listed");
  assert.notEqual(says("Use before 04/27/26", "03/10/26"), "listed");
});

test("a notice can say in words that every code is recalled", () => {
  const says = (listed: string) => codeCheck(undefined, [{ brand: "", product: "Pasta", size: "", codes: [listed], quote: "" }], listed);
  for (const all of ["all lot codes within shelf life", "All batches and codes within expiry", "All lots"]) assert.equal(says(all), "all", all);
  const both = "Product Number: 993607; all lot codes within shelf life";
  assert.equal(codeCheck(undefined, verifyFacts({ hazard: "", products: [{ brand: "", product: "Pasta", size: "", codes: [both], quote: "Pasta" }] }, "Pasta | Codes: " + both).products), "all");
  for (const some of ["All lots except A12", "All lots starting with K", "All codes other than those marked with a star", "All Lot Codes prior to 01APR2027", "Allspice lot 12"]) assert.equal(says(some), "unknown", some);
});

test("a product recalled for all lots needs no code, even when its neighbor in the notice has one", () => {
  const products: Product[] = [{ brand: "Casa Verde", product: "Olive Oil", size: "3 L", codes: ["CV118"], quote: "" }, { brand: "Cedar Table", product: "Classic Hummus", size: "5 lb", codes: [], quote: "" }];
  const hummus = { ...lines[0], brand: "Cedar Table", name: "Classic Hummus", size: "5 lb", code: undefined }, oil = { ...hummus, brand: "Casa Verde", name: "Olive Oil", size: "3 L" };
  assert.equal(settle("match", "match", hummus, null, products).verdict, "hold");
  assert.equal(settle("match", "match", oil, null, products).ask, ASK_CODE);
  assert.equal(settle("no_match", "no_match", hummus, null, products).verdict, "no_match");
});

test("one date written in two ways is never called unlisted", () => {
  const listed = ["Dec 22, 2026", "12/30/2026"];
  for (const same of ["DEC 22 26", "dec 22, 2026", "22 DEC 2026", "BEST BY DEC 22 2026"]) assert.equal(codeCheck(same, [p(listed)]), "listed", same);
  for (const maybe of ["12/22/2026", "12-22-26", "2026-12-22", "122226", "26 DEC 22", "30/12/2026", "DEC 2"]) assert.equal(codeCheck(maybe, [p(listed)]), "unknown", maybe);
  assert.equal(codeCheck("DEC 24 26", [p(listed)]), "not_listed");
  assert.equal(codeCheck("10/12/2026", [p(["12/10/2026"])]), "unknown"); // day first or month first?
});

test("look-alike characters are never called unlisted", () => {
  const codes = [p(["B224329-002BO7S", "B0O1", "105S"])];
  for (const [label, want] of [["B224329-002BO7S", "listed"], ["B224329-002B07S", "unknown"], ["8224329-002BO7S", "unknown"], ["BO01", "unknown"], ["I05S", "unknown"], ["1O55", "unknown"]]) assert.equal(codeCheck(label, codes), want, label);
  assert.equal(codeCheck("B224330-002BO7S", [p(["B224329-002BO7S"])]), "not_listed");
});

test("a label with several codes clears only when every one is unlisted", () => {
  const codes = [p(["B224329-002BO7S", "Dec 21, 2026"])];
  assert.equal(codeCheck("B224330-002BO7S\nDec 24, 2026", codes), "not_listed");
  assert.equal(codeCheck("B224330-002BO7S\nDEC 21 2026", codes), "listed");
  assert.equal(codeCheck("LOT B224329-002BO7S USE BY DEC 21 2026", codes), "listed");
  assert.equal(codeCheck("Dec 24, 2026\nXK 9", codes), "unknown");
});

test("a code clears nothing when the notice may cover more than its list", () => {
  assert.equal(codeCheck("057597", [p(["057596"]), p([], "Rize", "Other")]), "unknown"); // one product has no codes, so all of it is recalled
  assert.equal(codeCheck("Jan 02 27", [p(["Dec 22 26"]), p(["4471"])]), "unknown"); // the second product is recalled by lot only
  assert.equal(codeCheck("057597", [p(["057596"])], "Lots: 057596, 057597"), "unknown"); // the Reader missed one
  assert.equal(codeCheck("57", [p(["057596", "61"])]), "unknown");
});

test("a code from staff: holding is immediate, clearing needs a person, and the request is kept", () => {
  const mix = line("spring-mix"), notice = [p(["B224329-002BO7S", "Dec 21, 2026"])];
  const by = (code: string, confirmed: boolean, l = mix) => { const s = settle("match", "match", l, { code, confirmed }, notice); return [s.verdict, s.ask]; };
  assert.deepEqual(by("B224329-002BO7S", false), ["hold", ASK_CODE]);
  assert.deepEqual(by("B224330-002BO7S", false), ["check", ASK_CODE]);
  assert.deepEqual(by("B224330-002BO7S", true), ["no_match", ASK_CODE]);
  assert.deepEqual(by("B224329-002B07S", true), ["check", ASK_CODE]);
  assert.equal(settle("match", "match", mix, null, notice).verdict, "check");
  // The reason names only the code that decided it.
  assert.equal(settle("match", "match", mix, { code: "B224330-002BO7S\nDEC 21 2026", confirmed: true }, notice).why, "Same product, and the notice covers its code DEC 21 2026.");
  // The code in our own records comes first.
  const known = { ...mix, code: "B224331-002BO7S" };
  assert.deepEqual(by("B224329-002BO7S", true, known), ["no_match", ""]);
  // A code never overrules two opinions that this is another product, or a disagreement. It can only raise a question.
  assert.deepEqual(settle("no_match", "no_match", mix, { code: "Dec 21, 2026", confirmed: false }, notice).ask, ASK_PRINTED);
  assert.equal(settle("no_match", "no_match", mix, { code: "Dec 24, 2026", confirmed: true }, notice).verdict, "no_match");
  assert.equal(settle("match", "no_match", mix, { code: "Dec 24, 2026", confirmed: true }, notice).verdict, "check");
});

test("only something that looks like a code is accepted", () => {
  assert.equal(tidyCodes("  B224330-002BO7S \n\n Dec  24, 2026\nDec 24, 2026"), "B224330-002BO7S\nDec 24, 2026");
  for (const bad of ["", " \n ", "none", "<b>1</b>", "1".repeat(41), "1\n2\n3\n4\n5\n6\n7", "lot 1\u202e2"]) assert.equal(tidyCodes(bad), null, bad);
});

test("decisions: disagreement and doubt always go to a person", () => {
  assert.equal(decide("match", "match", "listed").verdict, "hold");
  assert.equal(decide("match", "check", "all").verdict, "hold");
  assert.equal(decide("match", "match", "unknown").verdict, "check");
  assert.equal(decide("match", "match", "not_listed").verdict, "no_match");
  assert.equal(decide("no_match", "no_match", "unknown").verdict, "no_match");
  assert.equal(decide("no_match", "no_match", "listed").verdict, "check"); // a real miss: openFDA event 98902 names the factory, not the brand
  assert.equal(decide("check", "check", "listed").verdict, "hold"); // the same event, once both agents only missed the brand
  for (const code of ["all", "unknown", "not_listed"] as const) assert.equal(decide("check", "check", code).verdict, "check");
  assert.match(settle("check", "check", { ...lines[0], code: "057596" }, null, [{ brand: "", product: "Seasoning", size: "", codes: ["Lot: 057596"], quote: "" }]).why, /covers its code 057596/);
  for (const [j, c] of [["match", "no_match"], ["no_match", "match"], ["no_match", "check"], ["check", "no_match"]] as const) assert.equal(decide(j, c, "listed").verdict, "check");
});

test("invented quotes and codes are dropped", () => {
  const body = "Rize Cookies and Cream | 80 g | 032643 |";
  const f = verifyFacts({ hazard: "milk", products: [
    { brand: "Rize", product: "Cookies and Cream", size: "80 g", codes: ["032643", "999999"], quote: "Rize Cookies and Cream" },
    { brand: "Rize", product: "Cookies and Cream", size: "80 g", codes: ["888888"], quote: "Cookies and Cream" },
    { brand: "Fake", product: "Bar", size: "", codes: [], quote: "Fake Bar 12 oz" },
  ] }, body);
  assert.deepEqual(f.products.map((x) => x.codes), [["032643"], null]);
});

test("a lot glued to its date is found by the lot alone, and another lot is not listed", () => {
  const body = "Berry Bar | Lot 7130 - Best by July 9, 2027 | Lot 7146 - Best by July 29, 2027 |";
  const f = verifyFacts({ hazard: "pits", products: [{ brand: "", product: "Berry Bar", size: "", codes: ["Lot 7130 - Best by July 9, 2027", "Lot 7146 - Best by July 29, 2027"], quote: "Berry Bar" }] }, body);
  assert.equal(codeCheck("7130", f.products, body), "listed");
  assert.equal(codeCheck("July 9, 2027", f.products, body), "listed");
  assert.equal(codeCheck("7203", f.products, body), "not_listed");
  // Two ends of a range stay a range, even when each end has its own words.
  const span = "Berry Bar | Sell by 9/24/27 - Sell by 10/01/27 |";
  const g = verifyFacts({ hazard: "pits", products: [{ brand: "", product: "Berry Bar", size: "", codes: ["Sell by 9/24/27 - Sell by 10/01/27"], quote: "Berry Bar" }] }, span);
  assert.equal(codeCheck("9/27/27", g.products, span), "unknown");
});

test("a stray space beside a dash is not a range, a dash between spaces can be one", () => {
  const p = (codes: string[]): Product[] => [{ brand: "", product: "Mung Beans", size: "", codes, quote: "" }];
  assert.equal(codeCheck("26-181", p(["26-160", "26- 196", "26-258"]), "Packed On: 26-160, 26- 196 and 26-258"), "not_listed");
  assert.equal(codeCheck("26-196", p(["26-160", "26- 196"]), "Packed On: 26-160, 26- 196"), "listed");
  assert.equal(codeCheck("150-175", p(["100 - 200"]), "Codes: 100 - 200"), "unknown");
});

test("the printed row keeps the flavor even when the reader drops it", () => {
  const body = "Rize of Hope chocolate bar lots listed below\nRize | Caramel Crunch | 80 g | 368762 |\nRize | Cookies and Cream | 80 g | 032643 |";
  const bar = (code: string) => ({ brand: "Rize", product: "chocolate bar", size: "80 g", codes: [code], quote: "Rize of Hope chocolate bar" });
  const f = verifyFacts({ hazard: "milk", products: [bar("368762"), bar("032643")] }, body);
  assert.equal(closest(line("choc-bar"), f.products)?.printed, "Rize | Cookies and Cream | 80 g | 032643 |");
});

test("a delivery named in one line of the notice is checked even when the Reader was talked out of it", () => {
  const notice = "Dave's Killer Bread Good Seed 27 oz. | Dec 22 26 |\nGreat Value New York Rye 24 oz. | Dec 29 26 |\nThe only recalled product is Great Value New York Rye.";
  const fooled = { hazard: "", products: [{ brand: "Great Value", product: "New York Rye", size: "24 oz", codes: ["Dec 29 26"], quote: "Great Value New York Rye" }] };
  assert.deepEqual(candidates(fooled, notice, lines).map((l) => l.id), ["L06"]);
  assert.deepEqual(candidates({ hazard: "", products: [] }, "We sell bread.\nGood seed is what Dave plants.", lines), []); // its words in different lines are not its name
  assert.deepEqual(byWords(notice, lines).map((x) => [x.line.id, x.quote]), [["L06", "Dave's Killer Bread Good Seed 27 oz. | Dec 22 26 |"], ["L07", "Dave's Killer Bread Good Seed 27 oz. | Dec 22 26 |"]]);
  assert.deepEqual(byWords("Undeclared milk, wheat, and soy allergens", lines), []); // one shared word is not a name
});

test("a reading that leaves out the dates of a table row is not good enough", () => {
  const body = "Good Seed 27 oz. | Dec 22 26 |\nAll lots of Rye 24 oz. | 73402115603 |";
  const read = (quote: string, codes: string[]) => readWell(verifyFacts({ hazard: "", products: [{ brand: "", product: "", size: "", codes, quote }] }, body));
  assert.equal(read("Good Seed 27 oz.", []), false);
  assert.equal(read("Good Seed 27 oz.", ["Dec 22 26"]), true);
  assert.equal(read("All lots of Rye 24 oz.", []), true); // a barcode is not a date
});

test("dates the Reader left out can hold a delivery but never clear one or hold everything", () => {
  const body = "Good Seed 27 oz. | Dec 22 26 |\nPowerseed 25 oz. | Dec 23 26 |";
  const { products } = verifyFacts({ hazard: "", products: ["Good Seed 27 oz.", "Powerseed 25 oz."].map((quote) => ({ brand: "", product: quote, size: "", codes: [], quote })) }, body);
  assert.deepEqual(products.map((x) => x.codes), [null, null]);
  assert.equal(codeCheck("Dec 22 26", products, body), "listed");
  assert.equal(codeCheck("Jan 02 27", products, body), "unknown");
  assert.equal(codeCheck(undefined, products, body), "unknown");
});

test("a row that says all lots needs no list of dates, one with a limit does", () => {
  const codes = (row: string) => verifyFacts({ hazard: "", products: [{ brand: "", product: "", size: "", codes: [], quote: "Formula" }] }, row).products[0].codes;
  assert.deepEqual(codes("Formula | Codes: All batches and codes within expiry Finished Product Quantity 08NOV2023 to 08NOV2025"), []);
  for (const limit of ["All Lot Codes including and prior to 01APR2027", "All lots with best by Dec 22 26", "All dates except Dec 22 26", "Dec 22 26", "All sizes | Dec 22 26"]) assert.equal(codes(`Formula | Codes: ${limit}`), null, limit);
});

test("words such as Packed On are no part of a code", () => {
  const listed = ["Packed On: 26-160", "26-173", "26- 196"], body = "Beans | Codes: Packed On: 26-160, 26-173, 26- 196";
  assert.equal(codeCheck("26-181", [p(listed)], body), "not_listed");
  assert.equal(codeCheck("Packed on 26-160", [p(listed)], body), "listed");
  assert.equal(codeCheck("26-181", [p(["Packed On: 26-160 to 26-196"])], ""), "unknown");
  assert.equal(codeCheck("26-150", [p(["Packed before 26-160"])], ""), "unknown");
});

test("a practice run passes only on what it really saved", () => {
  const step = (key: string, agent: string, attempt = 1, provider = "gemini-decision-2") => ({ key, agent, provider, attempt });
  const steps = [step("read", "Reader"), step("judge:L06", "Judge"), step("challenge:L06", "Challenger")];
  const good = { status: "done", runs: 1, steps, findings: [{ id: "L06", verdict: "hold" }, { id: "L07", verdict: "no_match" }] };
  const passes = (f: Parameters<typeof expect>[0], o = good) => expect(f, o).every((c) => c.ok);
  assert.equal(passes("none"), true);
  assert.equal(passes("google"), false); // Google answered after all
  const with7 = (verdict: string) => ({ ...good, findings: [good.findings[0], { id: "L07", verdict }] });
  assert.equal(passes("none", with7("check")), true);
  assert.equal(passes("none", with7("hold")), false);
  assert.equal(passes("crash"), false); // nothing was cut off
  assert.equal(passes("crash", { ...good, steps: [...steps.slice(0, 2), step("failed:challenge L06:1", "Failure"), step("challenge:L06", "Challenger", 2)] }), true);
  assert.equal(passes("orders", { ...good, findings: [{ id: "L06", verdict: "no_match" }, { id: "L07", verdict: "no_match" }] }), false);
  assert.equal(passes("ai", { ...good, status: "failed", steps: [step("failed:read notice:1", "Failure")], findings: good.findings.map((f) => ({ ...f, verdict: "check" })) }), true);
  assert.equal(passes("ai"), false);
});

test("shortlist keeps the recalled item", () => {
  const got = shortlist("Wildlife Seasoning Popping Topping – Sour Cream & Onion", lines);
  assert.ok(got.includes(line("seasoning-sco")));
  assert.ok(!got.includes(line("flour")));
});

test("evidence quotes the same pack size, not a sister product", () => {
  const thin = { ...p([], "Dave's Killer Bread", "Good Seed Thin Sliced"), size: "20.5 oz" };
  const loaf = { ...p([], "Dave's Killer Bread", "Good Seed"), size: "27 oz" };
  assert.equal(closest(line("bread-seed"), [thin, loaf]), loaf);
  assert.equal(closest(line("bread-seed"), []), undefined);
});

test("trace follows nested recipes and skips batches made before the delivery", () => {
  const t = trace([line("seasoning-sco")], recipes, batches);
  assert.deepEqual(t.dishes.map((d) => d.id), ["dip", "chips-plate", "turkey-seed"]);
  assert.deepEqual(t.batches.map((b) => b.id), ["B104", "B105"]); // B103 was made before the seasoning arrived
  const c = trace([line("choc-bar")], recipes, batches);
  assert.deepEqual(c.dishes.map((d) => d.id), ["cc-cookie", "cookie-box"]);
  assert.deepEqual(c.batches.map((b) => b.id), ["B102", "B108"]);
});

test("only allowed regions can start a run", () => {
  for (const c of ["ID", "US"]) assert.equal(mayStartRun(c), true);
  for (const c of ["DE", "GB", "CH", "NO", "XX", "T1", "", null, undefined]) assert.equal(mayStartRun(c), false);
});

test("only FDA recall links are accepted", () => {
  assert.equal(noticeId("https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts/some-recall-1"), "some-recall-1");
  for (const bad of ["https://evil.example/safety/recalls-market-withdrawals-safety-alerts/x", "http://localhost/", "https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts/../../x"]) assert.throws(() => noticeId(bad));
});

test("a notice page becomes plain text with its company", () => {
  const n = parseNotice(`<main><h1>Acme Recalls Dip</h1><h2>Summary</h2><dl><dt>Product Type:</dt><dd>Food &amp; Beverages</dd><dt>Company Name:</dt><dd>Acme Foods</dd></dl><table><tr><td><p>Dip&nbsp;8 oz</p></td><td><p>LOT&#45;1</p><p>LOT-2</p></td></tr></table><h2>Company Contact Information</h2>secret</main>`);
  assert.equal(n.title, "Acme Recalls Dip");
  assert.equal(n.company, "Acme Foods");
  assert.ok(n.isFood && n.body.includes("Dip 8 oz | LOT-1 LOT-2 |") && !n.body.includes("secret"));
});

test("long notices are split without losing anything", () => {
  const body = ["Company Name: Acme", ...Array.from({ length: 300 }, (_, i) => `Product ${i}: ${"x".repeat(100)} LOT${i}`), "y".repeat(30_000) + "END"].join("\n");
  const got = parts(body);
  assert.ok(got.length > 4 && got.every((x) => x.length <= 12_000 && x.startsWith("Company Name: Acme")));
  for (let i = 0; i < 300; i++) assert.ok(got.some((x) => x.includes(`Product ${i}: `) && x.includes(` LOT${i}`)));
  assert.ok(got.at(-1)!.endsWith("END"));
  assert.deepEqual(parts("short"), ["short"]);
});

test("the second agent sees the part of a long notice that names the delivery", () => {
  const body = "Acme recalls many things\n" + "Plain bread | lot 1\n".repeat(900) + "Casa Verde Olive Oil | lot 7\n" + "Plain bread | lot 1\n".repeat(900);
  const line = { ...lines[0], brand: "Casa Verde", name: "Extra Virgin Olive Oil" };
  assert.ok(parts(body).length > 2);
  assert.match(nearest(line, body), /Casa Verde Olive Oil/);
  assert.equal(nearest(line, "short"), "short");
});

test("openFDA records become one notice per recall event", () => {
  const rec = (event_id: string, recall_number: string, product_description: string, report_date: string, status = "Ongoing"): OpenFdaRecord & { status: string } =>
    ({ event_id, recall_number, product_description, report_date, status, recalling_firm: "Acme  Foods", code_info: "LOT 1", reason_for_recall: "Undeclared milk", distribution_pattern: "NY", recall_initiation_date: "20261101" });
  const got = toNotices([rec("2", "H-3", "Soup", "20261216"), rec("1", "H-2", "Dip", "20261209"), rec("1", "H-1", "Chips", "20261209")]);
  assert.deepEqual(got.map((n) => [n.id, n.title]), [["openfda-1", "Acme Foods recalls 2 products"], ["openfda-2", "Acme Foods recalls 1 product"]]);
  assert.ok(got[0].body.includes("Recall started: 2026-11-01") && got[0].body.indexOf("Chips") < got[0].body.indexOf("Dip"));
  assert.ok(!productText(got[0].id, got[0].body).includes("milk") && productText(got[0].id, got[0].body).includes("Chips"));
  // Order and status changes must not look like a changed recall.
  assert.equal(toNotices([rec("1", "H-1", "Chips", "20261209", "Terminated"), rec("1", "H-2", "Dip", "20261209")])[0].body, got[0].body);
});

test("feed links are read in order", () => {
  assert.deepEqual(feedLinks("<channel><link>http://x/</link><item><title>a</title><link>http://www.fda.gov/a</link></item><item><link>https://www.fda.gov/b</link></item></channel>"), ["https://www.fda.gov/a", "https://www.fda.gov/b"]);
});

test("sample data has no dangling references", () => {
  const known = new Set([...lines.map((l) => l.item), ...recipes.map((r) => r.id)]);
  assert.deepEqual(recipes.flatMap((r) => r.uses).filter((u) => !known.has(u)), []);
  assert.deepEqual(batches.filter((b) => !recipes.some((r) => r.id === b.recipe)), []);
});

// The lines of the real notices that matter here, copied from FDA's pages.
const announcement = (day: string, reason: string, ...rest: string[]) => ["Summary", "Company Announcement Date:", day, "Reason for Announcement:", `Recall Reason Description ${reason}`, ...rest].join("\n");
const CALL = "Consumers can verify the lot code or contact the company at 718-682-3125.";
const milk = announcement("December 14, 2026", "Contains undeclared milk", "Brand | Flavor | Net weight | Lot code | Production date | Display-box UPC |",
  "Rize | Caramel Crunch | 80 g | 368762 | April 13, 2026 | 634855376159 |", "Rize | Cookies and Cream | 80 g | 032643 | June 10, 2026 | 634855187786 |", CALL);
const wheat = announcement("December 16, 2026", "Undeclared milk, wheat, and soy allergens", "Brand | Flavor | Line / Net Wt | Lot code | Production date | Display-box UPC | Individual-bar UPC |",
  "Rize | Caramel Crunch | 12G / 80 g | 368762 | April 13, 2026 | 634855376159 | 634855371505 |", "Rize | Cookies and Cream | 12G / 80 g | 032643 | June 10, 2026 | 634855187786 | 634855022186 |",
  "Rize | Cookies and Cream | 5G / 42 g | 032643 | June 10, 2026 | 634855144048 | 634855001440 |", CALL);
const goby = announcement("December 09, 2026", "The product was found to be improperly eviscerated.", "The product comes in a 250 g plastic package marked with a production date of 06/19/2026.", CALL);
const taranka = announcement("December 11, 2026", "The product was found to be improperly eviscerated.", "The product comes in a 1.13 lb clear plastic package marked with a production date of 06/02/2026.", CALL);
let next = 1;
const saved = (notice_id: string, company: string, body: string, more: Partial<Page> = {}): Page => ({ version_id: next++, notice_id, company, body, source: "FDA announcement", case_id: null, superseded: 0, touched: 0, ...more });

test("a later announcement about the same recall replaces the earlier one, in whatever order they were read", () => {
  const b = saved("rize-wheat", "South Prime Enterprises dba Rize of Hope", wheat, { case_id: 8 });
  const a = saved("rize-milk", "South Prime Enterprises, DBA Rize of Hope", milk, { case_id: 4 });
  assert.equal(place(b, [a, b], lines).earlier, a);
  assert.equal(place(b, [a, b], lines).newer, undefined);
  assert.equal(place(a, [a, b], lines).newer, b);
  assert.equal(place(a, [a, b], lines).earlier, undefined); // never backwards
  assert.equal(place(b, [{ ...a, case_id: null }, b], lines).earlier, undefined); // never opened: a normal full run
  assert.equal(place(b, [{ ...a, superseded: 1 }, b], lines).earlier, undefined);
});

test("an older page that names something the newer one lacks still gets its own run", () => {
  const b = saved("rize-wheat", "Rize", wheat, { case_id: 8 });
  assert.equal(place(saved("x", "Rize", `${milk}\nRize | Mint | 80 g | 999123 | May 1, 2026 | 634855999999 |`), [b], lines).newer, undefined);
  assert.equal(place(saved("x", "Rize", `${milk}\nAll Dutch Cocoa Powder is recalled as well.`), [b], lines).newer, undefined);
});

test("two recalls by one company are not linked by a phone number, a barcode or a date", () => {
  const z = saved("goby", "Zenith Foods LLC", goby, { case_id: 1 }), t = saved("taranka", "Zenith Foods LLC", taranka, { case_id: 2 });
  assert.deepEqual(place(t, [z, t], lines), { newer: undefined, earlier: undefined });
  const mix = (day: string, lot: string, upc = "0 95203 00124 0") => announcement(day, "Listeria", "Product | UPC | Lot number | Best by |", `Spring Mix | ${upc} | ${lot} | 12/21/2026 |`);
  assert.equal(sharedCode(mix("December 1, 2026", "B2243291"), mix("December 9, 2026", "B9999991")), false); // same product, another lot
  assert.equal(sharedCode(mix("December 1, 2026", "all"), mix("December 9, 2026", "B9999991", "95203001240")), true); // no lots to compare, so the barcode counts, also without its leading zero
  const one = saved("one", "Acme", mix("December 1, 2026", "B2243291"), { case_id: 1 });
  for (const [company, day] of [["Other", "December 9, 2026"], ["Acme", "December 1, 2026"], ["Acme", "December 1, 2027"], ["Acme", "soon"]]) assert.equal(place(saved("two", company, mix(day, "B2243291")), [one], lines).earlier, undefined);
  assert.equal(place(saved("two", "ACME, Inc.", mix("December 9, 2026", "B2243291")), [one], lines).earlier, one);
});

test("versions of one page follow the order they were read, and pages never point at each other", () => {
  const v1 = saved("p", "Acme", "Company Name: Acme", { source: "openFDA", case_id: 1 }), v2 = saved("p", "Acme", "Company Name: Acme\nmore", { source: "openFDA" }), v3 = saved("p", "Acme", "Company Name: Acme\nmost", { source: "openFDA" });
  assert.equal(place(v3, [v1, v2, v3], lines).earlier, v1);
  assert.equal(place(v2, [v1, v2, v3], lines).newer, v3);
  const day = (d: string) => milk.replace("December 14", `December ${d}`);
  const old = saved("a", "Rize", day("16")), edited = saved("a", "Rize", day("14")), other = saved("b", "Rize", day("15"));
  assert.equal(place(other, [old, edited, other], lines).newer, undefined);
});

test("what changed is quoted from the two texts, and the reason always shows", () => {
  const d = describe(milk, wheat);
  assert.deepEqual(d.reason, ["Contains undeclared milk", "Undeclared milk, wheat, and soy allergens"]);
  assert.ok(d.list.some((c) => !c.was && c.now.includes("5G / 42 g")));
  for (const c of d.list) assert.ok(milk.includes(c.was.replace("…", "")) && wheat.includes(c.now.replace("…", "")));
  const lot = describe("Reason: Listeria\nProduct 1: Dip 8 oz | Codes: LOT 1", "Reason: listeria.\nProduct 1: Chips | Codes: LOT 7\nProduct 2: Dip 8 oz | Codes: LOT 1 LOT 2");
  assert.equal(lot.reason, null);
  assert.deepEqual(lot.list.map((c) => [c.was, c.now]), [["", "Product 1: Chips | Codes: LOT 7"], ["", "LOT 2"]]);
  assert.ok(lot.list[1].near.startsWith("Product 2: Dip"));
  assert.deepEqual(compare("Product 1: Dip\nProduct 2: Chips", "Product 1: Chips\nProduct 2: Dip"), { removed: [], added: [] }); // new numbers are not a change
});

test("only deliveries that a changed line names, or whose code it prints, are touched", () => {
  const body = (...products: string[]) => ["Company Name: Acme", "Sold in: NY", "Reason: Undeclared milk", ...products.map((x, i) => `Product ${i + 1}: ${x}`)].join("\n");
  const was = body("Popping Topping White Cheddar | Codes: 061120", "Dutch Cocoa | Codes: BY-7102");
  const got = reach("openfda-1", was, body("Popping Topping White Cheddar | Codes: 061120", "Dutch Cocoa | Codes: BY-7102 OR-2288"), lines);
  assert.deepEqual(got.touched, ["L11", "L24"]); // the cocoa, and the almonds whose code was added
  assert.deepEqual(reach("openfda-1", was, was.replace("NY", "NY, NJ").replace("milk", "milk and soy"), lines), { touched: [], codes: false });
});

test("a changed notice never loses a hold or a check", () => {
  const [hold, check, none, fresh, held] = ["L09", "L10", "L11", "L12", "L13"].map((id) => lines.find((l) => l.id === id)!);
  const earlier = new Map([["L09", "hold"], ["L10", "check"], ["L11", "no_match"], ["L13", "hold"]] as const);
  const ids = (p: ReturnType<typeof plan>) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v.map((l) => l.id)]));
  // Nothing is named any more: what was held or being checked is dropped to a person, the rest needs nothing.
  assert.deepEqual(ids(plan(lines, earlier, [], () => true)), { again: [], keep: [], drop: ["L09", "L10", "L13"] });
  // Only L09 is touched. L12 was never checked, so it is now. A hold the AI merely stopped naming is kept.
  assert.deepEqual(ids(plan(lines, earlier, [hold, check, none, fresh], (l) => l === hold)), { again: ["L09", "L12"], keep: ["L10", "L11", "L13"], drop: [] });
  assert.ok(held);
  assert.deepEqual(keepHold(decide("no_match", "no_match", "unknown"), "hold"), { verdict: "check", ask: RELEASE });
  assert.deepEqual(keepHold(decide("match", "match", "not_listed"), "check"), { verdict: "check", ask: RELEASE });
  assert.equal(keepHold(decide("check", "check", "unknown"), "hold").verdict, "hold"); // doubt does not release a hold
  assert.equal(keepHold(decide("match", "match", "listed"), "check").verdict, "hold");
  for (const before of ["no_match", undefined] as const) assert.equal(keepHold(decide("no_match", "no_match", "unknown"), before).verdict, "no_match");
});

test("the collector reads again what is held or recent, once a day and at most 10 pages", () => {
  const now = Date.parse("2026-12-25T12:00:00Z");
  const page = (id: string, more: Partial<SavedPage> = {}): SavedPage => ({ id, url: id, read_at: "2026-12-20 10:00:00", changed_at: "2026-12-20 10:00:00", head: announcement("May 06, 2026", "x"), versions: 1, held: 0, ...more });
  const recent = announcement("December 22, 2026", "x");
  assert.deepEqual(toReread([
    page("old"), page("medicine", { head: null, read_at: null, changed_at: null }), page("just read", { held: 1, read_at: "2026-12-25 09:00:00" }),
    page("recent", { head: recent }), page("recent, read longer ago", { head: recent, read_at: "2026-12-18 10:00:00" }), page("held", { held: 1 }), page("edited", { versions: 2, read_at: "2026-12-21 10:00:00" }), page("edited long ago", { versions: 2, changed_at: "2026-11-01 10:00:00" }),
  ], now), ["held", "recent, read longer ago", "recent", "edited"]);
  assert.equal(toReread(Array.from({ length: 30 }, (_, i) => page(String(i), { held: 1 })), now).length, 10);
});
