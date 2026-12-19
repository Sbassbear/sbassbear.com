// npm test: runs the real backend locally and votes as various people.

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { isPayingPatron, normalEmail } from "../src/auth.js";
import { API, call, logIn } from "./client.mjs";
import { startBackend } from "./servers.mjs";

let backend, admin;
before(async () => {
  backend = await startBackend();
  admin = (await logIn("google", "You (admin)", { admin: true })).session;
});
after(() => backend?.stop());

const seen = async (id) => {
  const poll = (await call("/admin/polls", { session: admin })).polls.find((p) => p.id === id);
  return { id, poll, code: poll.youtubeLink.split("#yt=")[1], options: poll.options.map((o) => o.id) };
};
const newPoll = async (extra = {}) => {
  const { id } = await call("/admin/polls", { method: "POST", session: admin, body: { question: "Q?", options: ["A", "B"], ...extra } });
  return seen(id);
};
const vote = (poll, i, who) => call(`/polls/${poll.id}/vote`, { method: "POST", body: { optionId: poll.options[i] }, ...who });
const tally = async (poll) => (await seen(poll.id)).poll.options.map((o) => [o.patreon, o.youtube]);

// Each test has its own poll, so they can all run at once. Together they make fewer
// than 10 polls, which is as many as the public list shows.
describe("polls", { concurrency: true }, () => {
  test("a patron votes once, can change it, and sees results only after voting", async () => {
    const poll = await newPoll();
    const { session, page, nonce } = await logIn("patreon", "Paying patron");
    assert.equal(page, "http://127.0.0.1:8471/polls/");
    assert.equal(nonce, "n1");
    const shown = (await call("/polls", { session })).polls.find((p) => p.id === poll.id);
    assert.equal(shown.canVote, true);
    assert.equal(shown.options[0].votes, undefined);
    assert.equal((await vote(poll, 0, { session })).myVote, poll.options[0]);
    const changed = await vote(poll, 1, { session });
    assert.deepEqual(changed.options.map((o) => o.votes), [0, 1]);
    // a fresh login is still the same voter
    await vote(poll, 0, { session: (await logIn("patreon", "Paying patron")).session });
    assert.deepEqual(await tally(poll), [[1, 0], [0, 0]]);
    await vote(poll, 1, { session: (await logIn("patreon", "Another paying patron")).session });
    assert.deepEqual(await tally(poll), [[1, 0], [1, 0]]);
  });

  test("only paying patrons of this campaign get in", async () => {
    for (const name of ["Free follower", "Declined patron", "Free trial", "Pays a different creator", "Not a member"]) {
      const r = await logIn("patreon", name);
      assert.equal(r.error, "not_paying", name);
      assert.equal(r.session, undefined, name);
    }
  });

  test("YouTube members need this poll's current link", async () => {
    const [poll, other] = await Promise.all([newPoll(), newPoll()]);
    const { session } = await logIn("google", "YouTube member");
    assert.equal((await vote(poll, 0, { session })).error, "need_link");
    assert.equal((await vote(poll, 0, { session, codes: other.code })).error, "need_link");
    assert.equal((await vote(poll, 0, { session, codes: `${other.code},${poll.code}` })).status, 200);
    await call(`/admin/polls/${poll.id}/new-link`, { method: "POST", session: admin });
    const late = (await logIn("google", "Another YouTube member")).session;
    assert.equal((await vote(poll, 0, { session: late, codes: poll.code })).error, "need_link");
    assert.equal((await vote(poll, 0, { session: late, codes: (await seen(poll.id)).code })).status, 200);
    assert.deepEqual(await tally(poll), [[0, 2], [0, 0]]);
  });

  test("the same email on both platforms is one vote", async () => {
    const poll = await newPoll();
    await vote(poll, 0, { session: (await logIn("patreon", "Patron with a Gmail address")).session });
    const google = (await logIn("google", "Same person as the Gmail patron")).session;
    assert.equal((await vote(poll, 1, { session: google, codes: poll.code })).status, 200);
    assert.deepEqual(await tally(poll), [[0, 0], [1, 0]]);
  });

  test("a burst of simultaneous votes counts once", async () => {
    const poll = await newPoll();
    const { session } = await logIn("patreon", "Paying patron");
    const all = await Promise.all(Array.from({ length: 12 }, (_, i) => vote(poll, i % 2, { session })));
    assert.ok(all.every((r) => r.status === 200));
    assert.equal((await tally(poll)).flat().reduce((a, b) => a + b), 1);
  });

  test("closed polls refuse votes and show results to everyone", async () => {
    const poll = await newPoll();
    const { session } = await logIn("patreon", "Paying patron");
    await vote(poll, 0, { session });
    await call(`/admin/polls/${poll.id}/close`, { method: "POST", session: admin });
    assert.equal((await vote(poll, 1, { session })).error, "closed");
    const shown = (await call("/polls")).polls.find((p) => p.id === poll.id);
    assert.deepEqual(shown.options.map((o) => o.votes), [1, 0]);
    await call(`/admin/polls/${poll.id}/reopen`, { method: "POST", session: admin });
    assert.equal((await vote(poll, 1, { session })).status, 200);

    const closesAt = Date.now() + 1500;
    const timed = await newPoll({ closesAt });
    await new Promise((r) => setTimeout(r, closesAt - Date.now() + 100));
    assert.equal((await vote(timed, 0, { session })).error, "closed");
  });

  test("admin is for admins", async () => {
    const r = await logIn("google", "YouTube member", { admin: true });
    assert.equal(r.error, "not_admin");
    const voter = (await logIn("patreon", "Paying patron")).session;
    for (const session of [undefined, voter, `x${admin}`]) {
      assert.equal((await call("/admin/polls", { session })).status, 401);
      assert.equal((await call("/admin/polls", { method: "POST", session, body: {} })).status, 401);
    }
    assert.equal((await call("/polls", { session: admin })).platform, null); // and not a voter login
  });

  test("tampered sessions, other browsers' logins and bad input are refused", async () => {
    const poll = await newPoll();
    const { session, asked } = await logIn("patreon", "Paying patron");
    assert.equal(asked.searchParams.get("scope"), "identity identity[email]");
    const [body, sig] = session.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url")), voter: "x" })).toString("base64url");
    assert.equal((await vote(poll, 0, { session: `${forged}.${sig}` })).status, 401);
    assert.equal((await vote(poll, 0, {})).status, 401);
    assert.equal((await logIn("patreon", "Paying patron", { dropCookie: true })).error, "expired");
    assert.equal((await vote({ ...poll, options: ["nope"] }, 0, { session })).status, 400);
    for (const bad of [{ options: ["A"] }, { question: " " }, { closesAt: 5 }, { options: "AB" }]) {
      const r = await call("/admin/polls", { method: "POST", session: admin, body: { question: "Q?", options: ["A", "B"], ...bad } });
      assert.equal(r.status, 400, JSON.stringify(bad));
    }
  });

  test("deleting a poll removes it, and only the site may call the API", async () => {
    const poll = await newPoll();
    await vote(poll, 0, { session: (await logIn("patreon", "Paying patron")).session });
    assert.equal((await call(`/admin/polls/${poll.id}`, { method: "DELETE", session: admin })).status, 200);
    const list = await call("/polls");
    assert.ok(!list.polls.some((p) => p.id === poll.id));
    assert.equal(list.headers.get("access-control-allow-origin"), "http://127.0.0.1:8471");
    const pre = await fetch(`${API}/polls`, { method: "OPTIONS" });
    assert.match(pre.headers.get("access-control-allow-headers"), /X-Poll-Codes/);
  });

  test("email matching and the campaign check", () => {
    assert.equal(normalEmail("A.b+c@GoogleMail.com"), "ab@gmail.com");
    assert.equal(normalEmail("A.b+c@example.com"), "a.b+c@example.com");
    assert.throws(() => isPayingPatron({}, ""));
  });
});
