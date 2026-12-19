// Runs the backend locally with a throwaway database and pretend Patreon/Google logins.

import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const wrangler = join(root, "node_modules/wrangler/bin/wrangler.js");

const patron = (id, email, member = {}, campaign = "1111") => ({
  id,
  email,
  campaign,
  member: { patron_status: "active_patron", currently_entitled_amount_cents: 500, is_free_trial: false, is_gifted: false, ...member },
});

const PEOPLE = {
  patreon: {
    "Paying patron": patron("p1", "pat@example.com"),
    "Another paying patron": patron("p2", "sam@example.com"),
    "Free follower": patron("p3", "free@example.com", { patron_status: null, currently_entitled_amount_cents: 0 }),
    "Declined patron": patron("p4", "declined@example.com", { patron_status: "declined_patron" }),
    "Free trial": patron("p5", "trial@example.com", { is_free_trial: true }),
    "Pays a different creator": patron("p6", "other@example.com", {}, "2222"),
    "Not a member": { id: "p7", email: "none@example.com" },
    "Patron with a Gmail address": patron("p8", "two.accounts@gmail.com"),
    "The creator": { id: "p9", email: "creator@example.com" },
  },
  google: {
    "YouTube member": { id: "g1", email: "yt@example.com" },
    "Another YouTube member": { id: "g2", email: "yt2@example.com" },
    "Same person as the Gmail patron": { id: "g3", email: "TwoAccounts+yt@gmail.com" },
    "You (admin)": { id: "g4", email: "admin@example.com" },
  },
};

const escape = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function fakeLogins() {
  return createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const provider = url.pathname.split("/")[1];
    const send = (body, type = "application/json") => {
      res.writeHead(200, { "Content-Type": type });
      res.end(type === "application/json" ? JSON.stringify(body) : body);
    };

    if (/(authorize|auth)$/.test(url.pathname)) {
      const links = Object.keys(PEOPLE[provider]).map((name) => {
        const back = new URL(url.searchParams.get("redirect_uri"));
        back.search = new URLSearchParams({ code: name, state: url.searchParams.get("state") });
        return `<p><a href="${escape(back.href)}">${escape(name)}</a></p>`;
      });
      const page = `<!doctype html><title>Pretend login</title><body style="font:18px system-ui;padding:2rem"><h1>Pretend ${provider} login</h1><p>Log in as:</p>${links.join("")}`;
      return send(page, "text/html");
    }
    if (/token$/.test(url.pathname)) {
      let body = "";
      for await (const chunk of req) body += chunk;
      const name = new URLSearchParams(body).get("code");
      if (provider === "patreon") return send({ access_token: name });
      const who = PEOPLE.google[name];
      const claims = { aud: "preview-google", sub: who.id, email: who.email, email_verified: true };
      return send({ id_token: `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.x` });
    }
    const who = PEOPLE.patreon[req.headers.authorization?.replace("Bearer ", "")];
    if (!who) return res.writeHead(404).end(); // e.g. the browser asking for a favicon
    send({
      data: { type: "user", id: who.id, attributes: { email: who.email, is_email_verified: true } },
      included: who.member && [
        { type: "member", id: "m", attributes: who.member, relationships: { campaign: { data: { type: "campaign", id: who.campaign } } } },
      ],
    });
  });
}

export async function startBackend() {
  const db = mkdtempSync(join(tmpdir(), "polls-preview-"));
  const args = (...rest) => [wrangler, ...rest, "--persist-to", db];

  const made = spawnSync(process.execPath, args("d1", "execute", "sbassbear-polls", "--local", "--file", "schema.sql"), {
    cwd: root,
    encoding: "utf8",
  });
  if (made.status !== 0) throw new Error(made.stdout + made.stderr);

  const logins = fakeLogins().listen(8790, "127.0.0.1");
  const worker = spawn(
    process.execPath,
    args("dev", "--ip", "127.0.0.1", "--port", "8787", "--env-file", "test/preview.env", "--show-interactive-dev-session=false"),
    { cwd: root, stdio: ["ignore", "pipe", "pipe"] },
  );
  let log = "";
  for (const s of [worker.stdout, worker.stderr]) s.on("data", (d) => (log += d));

  const stop = async () => {
    logins.close();
    logins.closeAllConnections();
    if (worker.exitCode === null) {
      const gone = new Promise((r) => worker.once("exit", r));
      // wrangler has its own child process, which a plain kill leaves behind on Windows
      if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(worker.pid), "/t", "/f"]);
      else worker.kill();
      await gone;
    }
    // Windows takes a moment to let go of the database files
    for (let tries = 25; ; tries--) {
      try {
        return rmSync(db, { recursive: true, force: true });
      } catch (err) {
        if (!tries) throw err;
        await new Promise((r) => setTimeout(r, 200));
      }
    }
  };

  const giveUp = Date.now() + 30_000;
  while (worker.exitCode === null && Date.now() < giveUp) {
    if (await fetch("http://127.0.0.1:8787/polls").then((r) => r.ok, () => false)) return { stop };
    await new Promise((r) => setTimeout(r, 200));
  }
  await stop();
  throw new Error(`The backend didn't start:\n${log}`);
}
