// npm run preview: the whole thing on this computer, with pretend logins.

import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { call, logIn } from "./client.mjs";
import { startBackend } from "./servers.mjs";

const site = normalize(fileURLToPath(new URL("../../", import.meta.url)));
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp" };

const backend = await startBackend();
const { session } = await logIn("google", "You (admin)", { admin: true });
await call("/admin/polls", {
  method: "POST",
  session,
  body: { question: "Sample poll: what should I remix next?", description: "", options: ["Option one", "Option two", "Option three"] },
});
const link = (await call("/admin/polls", { session })).polls[0].youtubeLink;

createServer((req, res) => {
  let file = normalize(join(site, decodeURIComponent(new URL(req.url, "http://x").pathname)));
  if (file.endsWith(sep)) file = join(file, "index.html");
  if (!file.startsWith(site) || !existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end("Not found");
  res.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream", "Cache-Control": "no-store" });
  createReadStream(file).pipe(res);
}).listen(8471, "127.0.0.1", () =>
  console.log(`
Voting page:          http://127.0.0.1:8471/polls/
As a YouTube member:  ${link}
Admin page:           http://127.0.0.1:8471/polls/admin/

The logins are pretend and the votes vanish when you stop this with Ctrl+C.`),
);

process.on("SIGINT", async () => {
  await backend.stop();
  process.exit();
});
