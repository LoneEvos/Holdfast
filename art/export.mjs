// Turns the rendered pictures in art/out into the small web pictures in public/shelf. sharp comes with wrangler.
import { existsSync, mkdirSync } from "node:fs";
import sharp from "sharp";

const to = new URL("../public/shelf/", import.meta.url), from = (n) => new URL(`out/${n}.png`, import.meta.url);
const path = (u) => decodeURIComponent(u.pathname).replace(/^\/(\w:)/, "$1");
mkdirSync(to, { recursive: true });
for (const n of ["jar", "bread", "greens", "bar", "tub", "sack", "carton", "jug", "eggs", "empty"].filter((n) => existsSync(from(n))))
  await sharp(path(from(n))).resize(560, 700).webp({ quality: 80, smartSubsample: true }).toFile(path(new URL(`${n}.webp`, to)));
