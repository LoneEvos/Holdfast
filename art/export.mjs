// Turns the rendered pictures in art/out into the small web pictures in public/shelf. sharp comes with wrangler.
// They are cut to the food on its shelf and made wide with plain wall at both sides, so a card of any width shows the whole package.
import { existsSync, mkdirSync } from "node:fs";
import sharp from "sharp";

const to = new URL("../public/shelf/", import.meta.url), from = (n) => new URL(`out/${n}.png`, import.meta.url);
const path = (u) => decodeURIComponent(u.pathname).replace(/^\/(\w:)/, "$1");
const W = 438, H = 400, SIDE = 513;
const cut = async (n) => sharp(await sharp(path(from(n))).resize(560, 700).extract({ left: 0, top: 60, width: 560, height: 511 }).toBuffer()).resize(W, H).png().toBuffer();
mkdirSync(to, { recursive: true });
// The outer part of the empty shelf, averaged to one column and stretched: the wall goes on without stripes.
const empty = await cut("empty");
const wall = async (left) => sharp(await sharp(await sharp(empty).extract({ left, top: 0, width: 60, height: H }).toBuffer()).resize(1, H, { fit: "fill" }).png().toBuffer()).resize(SIDE, H, { fit: "fill" }).png().toBuffer();
const [left, right] = [await wall(0), await wall(W - 60)];
for (const n of ["jar", "bread", "greens", "bar", "tub", "sack", "carton", "jug", "eggs", "empty"].filter((n) => existsSync(from(n))))
  await sharp({ create: { width: W + 2 * SIDE, height: H, channels: 3, background: "#c5d3d8" } })
    .composite([{ input: left, left: 0, top: 0 }, { input: await cut(n), left: SIDE, top: 0 }, { input: right, left: SIDE + W, top: 0 }])
    .webp({ quality: 80, smartSubsample: true }).toFile(path(new URL(`${n}.webp`, to)));
