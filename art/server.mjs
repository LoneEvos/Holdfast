import { createServer } from "node:http"; import { mkdir, readFile, writeFile } from "node:fs/promises"; import { basename, join, dirname } from "node:path"; import { fileURLToPath } from "node:url";
const dir = dirname(fileURLToPath(import.meta.url));
createServer(async (q, r) => {
  const u = new URL(q.url, "http://x");
  if (q.method === "POST") { const b = []; for await (const c of q) b.push(c); await mkdir(join(dir, "out"), { recursive: true }); await writeFile(join(dir, "out", basename(u.searchParams.get("name"))), Buffer.concat(b)); return r.end("ok"); }
  const f = u.pathname === "/" ? "index.html" : u.pathname.slice(1);
  try { const d = await readFile(join(dir, f)); r.setHeader("content-type", f.endsWith(".html") ? "text/html" : f.endsWith(".png") ? "image/png" : "text/plain"); r.setHeader("cache-control","no-store"); r.end(d); } catch { r.statusCode = 404; r.end("no"); }
}).listen(3071, "127.0.0.1");
