// The picture of a delivery on the cold room shelf, with strips in front of it while it is on hold.
import { hang } from "./curtain.js";
import { el } from "./dom.js";

// Drawn packages without a brand. A delivery that is not in this list is shown as a carton.
const PICTURE = {
  jar: ["seasoning-sco", "seasoning-cheddar", "vanilla"], bread: ["bread-seed", "bread-powerseed", "bread-rye"], greens: ["spring-mix", "arugula", "romaine"],
  bar: ["choc-bar"], tub: ["hummus", "sour-cream", "cream-cheese"], jug: ["milk", "olive-oil"], eggs: ["eggs"],
  sack: ["choc-chips", "cocoa", "flour", "flour-ww", "oats", "sugar", "brown-sugar", "almonds", "onion"],
};
const src = (item) => `/shelf/${Object.keys(PICTURE).find((k) => PICTURE[k].includes(item)) ?? "carton"}.webp`;
const EMPTY = "/shelf/empty.webp";
const photo = (from) => el("img", { src: from, alt: "", width: 560, height: 700, decoding: "async" }); // the words next to it say what it is

/** Decided in the last minute: the strips still hang when the shelf appears, and part in front of the person who looks. */
const fresh = (line) => line.decision && Date.now() - Date.parse(`${line.decision.at.replace(" ", "T")}Z`) < 60_000;

const kept = new Map();
/** The same strips stay on the screen between refreshes, so they part in front of the person who ends a hold. */
export function picture(where, line, closed) {
  const key = `${where} ${line.id}`;
  if (!kept.has(key)) kept.set(key, hang(el("div", {}, photo(src(line.item))), { strips: 7, open: !closed && !fresh(line), react: true, view: [0.27, 0.815] }));
  const curtain = kept.get(key), img = curtain.box.querySelector("img");
  const now = line.decision?.action === "removed" ? EMPTY : src(line.item);
  if (img.getAttribute("src") !== now) img.src = now;
  curtain.part(!closed);
  return curtain.box;
}
/** A free place on the shelf, so a row always looks like one shelf. */
export const free = () => el("div", { className: "ticket free", "aria-hidden": "true" }, el("div", { className: "curtain parted" }, photo(EMPTY)));
