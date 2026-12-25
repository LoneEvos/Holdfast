// Turns openFDA food recall records into notices. One recall event can hold many products.
import type { Notice } from "./notice.ts";

export type OpenFdaRecord = {
  event_id: string; recall_number: string; recalling_firm: string; product_description: string; code_info: string; more_code_info?: string;
  reason_for_recall: string; distribution_pattern: string; recall_initiation_date: string; report_date: string;
};

const flat = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const day = (s: string) => s.replace(/^(\d{4})(\d\d)(\d\d)$/, "$1-$2-$3");

/** Oldest first. Fields that change without changing what is recalled, such as status and class, are left out. */
export function toNotices(records: OpenFdaRecord[]): Notice[] {
  const events = new Map<string, OpenFdaRecord[]>();
  for (const r of records) events.set(r.event_id, [...(events.get(r.event_id) ?? []), r]);
  return [...events.values()]
    .sort((a, b) => a[0].report_date.localeCompare(b[0].report_date) || a[0].event_id.localeCompare(b[0].event_id))
    .map((rs) => {
      rs.sort((a, b) => a.recall_number.localeCompare(b.recall_number));
      const [r] = rs;
      return {
        id: `openfda-${r.event_id}`,
        link: `https://www.accessdata.fda.gov/scripts/ires/?Event=${r.event_id}`,
        title: `${flat(r.recalling_firm)} recalls ${rs.length === 1 ? "1 product" : `${rs.length} products`}`,
        company: flat(r.recalling_firm),
        source: "openFDA",
        isFood: true,
        body: [
          `Company Name: ${flat(r.recalling_firm)}`,
          `Recall started: ${day(r.recall_initiation_date)}`,
          `Sold in: ${flat(r.distribution_pattern)}`,
          `Reason: ${[...new Set(rs.map((x) => flat(x.reason_for_recall)))].join(" / ")}`,
          ...rs.map((x, i) => `Product ${i + 1}: ${flat(x.product_description)} | Codes: ${flat(`${x.code_info ?? ""} ${x.more_code_info ?? ""}`) || "not given"}`),
        ].join("\n"),
      };
    });
}

/** The part of a notice that names what is recalled. "Undeclared milk" in the reason must not match a milk delivery. Other notices are used whole. */
export const productText = (id: string, body: string) =>
  id.startsWith("openfda-") ? body.split("\n").filter((l) => /^(Company Name|Product \d+):/.test(l)).join("\n") : body;
