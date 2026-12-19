// Backend for sbassbear.com/polls: logins, votes and the admin API.

import { callback, start } from "./auth.js";
import { deleteClip, saveClip, serveClip } from "./clips.js";
import { randomId, verify } from "./crypto.js";
import { HttpError } from "./errors.js";

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);

    const login = pathname.match(/^\/auth\/(patreon|google)\/(start|callback)$/);
    if (login && request.method === "GET") return (login[2] === "start" ? start : callback)(request, env, login[1]);

    const clip = pathname.match(/^\/clips\/([\w.-]+)$/);
    if (clip && request.method === "GET") return serveClip(request, env, clip[1]);

    const cors = {
      "Access-Control-Allow-Origin": new URL(env.SITE_URL).origin,
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE",
      "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Poll-Codes",
      "Access-Control-Max-Age": "86400",
      "Cache-Control": "no-store",
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    try {
      return Response.json(await route(request, env, pathname), { headers: cors });
    } catch (err) {
      if (err instanceof HttpError) return Response.json({ error: err.message }, { status: err.status, headers: cors });
      console.error(err.stack);
      return Response.json({ error: "server" }, { status: 500, headers: cors });
    }
  },
};

async function route(request, env, path) {
  const token = (request.headers.get("Authorization") ?? "").replace(/^Bearer /, "");
  const is = (method, re) => (request.method === method ? path.match(re) : null);
  let m;

  if (is("GET", /^\/polls$/)) return listPolls(request, env, await verify(env.APP_SECRET, "voter", token));
  if ((m = is("POST", /^\/polls\/([\w-]+)\/vote$/))) {
    const session = await verify(env.APP_SECRET, "voter", token);
    if (!session) throw new HttpError(401, "login");
    return vote(request, env, session, m[1]);
  }

  if (path.startsWith("/admin/")) {
    if (!(await verify(env.APP_SECRET, "admin", token))) throw new HttpError(401, "login");
    if (is("GET", /^\/admin\/polls$/)) return adminList(env);
    if (is("POST", /^\/admin\/polls$/)) return createPoll(env, await json(request));
    if ((m = is("DELETE", /^\/admin\/polls\/([\w-]+)$/))) return deletePoll(env, m[1]);
    if ((m = is("PUT", /^\/admin\/options\/([\w-]+)\/clip$/))) return setClip(env, m[1], await saveClip(env, request));
    if ((m = is("DELETE", /^\/admin\/options\/([\w-]+)\/clip$/))) return setClip(env, m[1], null);
    if ((m = is("POST", /^\/admin\/polls\/([\w-]+)\/(close|reopen|new-link)$/))) {
      if (m[2] === "close") return change(env, "UPDATE polls SET closes_at = ? WHERE id = ?", Date.now(), m[1]);
      if (m[2] === "reopen") return change(env, "UPDATE polls SET closes_at = NULL WHERE id = ?", m[1]);
      return change(env, "UPDATE polls SET yt_code = ? WHERE id = ?", randomId(), m[1]);
    }
  }
  throw new HttpError(404, "not_found");
}

const json = async (request) => {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") throw new HttpError(400, "bad_request");
  return body;
};

const change = async (env, sql, ...args) => {
  const { meta } = await env.DB.prepare(sql).bind(...args).run();
  if (!meta.changes) throw new HttpError(404, "not_found");
  return { ok: true };
};

const isClosed = (poll) => poll.closes_at !== null && poll.closes_at <= Date.now();

// Codes from members-only YouTube links this browser has opened.
const heldCodes = (request) => (request.headers.get("X-Poll-Codes") ?? "").split(",").slice(0, 50);

// Patreon logins only succeed for paying patrons; Google ones also need the poll's link.
const mayVote = (session, poll, codes) => session.platform === "patreon" || codes.includes(poll.yt_code);

const findVote = (env, pollId, session) =>
  env.DB.prepare(
    "SELECT id, option_id FROM votes WHERE poll_id = ?1 AND (voter = ?2 OR email = ?3) ORDER BY voter = ?2 DESC LIMIT 1",
  )
    .bind(pollId, session.voter, session.email)
    .first();

const optionsOf = async (env, pollId) =>
  (await env.DB.prepare("SELECT id, label, clip FROM options WHERE poll_id = ? ORDER BY position").bind(pollId).all()).results;

const countsOf = async (env, pollId) =>
  (
    await env.DB.prepare("SELECT option_id, platform, COUNT(*) AS n FROM votes WHERE poll_id = ? GROUP BY option_id, platform")
      .bind(pollId)
      .all()
  ).results;

/* ---------- voters ---------- */

async function listPolls(request, env, session) {
  // 10 keeps a page view inside the free plan's 50 database calls.
  const { results } = await env.DB.prepare("SELECT * FROM polls ORDER BY created_at DESC LIMIT 10").all();
  const codes = heldCodes(request);
  const polls = await Promise.all(results.map((poll) => publicPoll(env, poll, session, codes)));
  return { platform: session?.platform ?? null, polls };
}

async function publicPoll(env, poll, session, codes) {
  const closed = isClosed(poll);
  const mine = session ? await findVote(env, poll.id, session) : null;
  const options = await optionsOf(env, poll.id);
  // Running totals stay hidden until you've voted, so they can't sway anyone.
  if (mine || closed) {
    const counts = await countsOf(env, poll.id);
    for (const o of options) o.votes = counts.filter((c) => c.option_id === o.id).reduce((sum, c) => sum + c.n, 0);
  }
  return {
    id: poll.id,
    question: poll.question,
    description: poll.description,
    closesAt: poll.closes_at,
    closed,
    options,
    myVote: mine?.option_id ?? null,
    canVote: !closed && !!session && (!!mine || mayVote(session, poll, codes)),
  };
}

async function vote(request, env, session, pollId) {
  const { optionId } = await json(request);
  const poll = await env.DB.prepare("SELECT * FROM polls WHERE id = ?").bind(pollId).first();
  if (!poll) throw new HttpError(404, "not_found");
  if (isClosed(poll)) throw new HttpError(409, "closed");
  if (!(await optionsOf(env, pollId)).some((o) => o.id === optionId)) throw new HttpError(400, "bad_request");
  const codes = heldCodes(request);

  const update = (id) =>
    env.DB.prepare("UPDATE votes SET option_id = ?, updated_at = ? WHERE id = ?").bind(optionId, Date.now(), id).run();

  const mine = await findVote(env, pollId, session);
  if (mine) await update(mine.id);
  else {
    if (!mayVote(session, poll, codes)) throw new HttpError(403, "need_link");
    const { meta } = await env.DB.prepare(
      "INSERT INTO votes (poll_id, option_id, platform, voter, email, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
    )
      .bind(pollId, optionId, session.platform, session.voter, session.email, Date.now())
      .run();
    // Two requests at once: the other one got in first, so change that vote instead.
    if (!meta.changes) await update((await findVote(env, pollId, session)).id);
  }
  return publicPoll(env, poll, session, codes);
}

/* ---------- admin ---------- */

async function adminList(env) {
  const { results } = await env.DB.prepare("SELECT * FROM polls ORDER BY created_at DESC LIMIT 20").all();
  const polls = await Promise.all(
    results.map(async (poll) => {
      const [options, counts] = await Promise.all([optionsOf(env, poll.id), countsOf(env, poll.id)]);
      for (const o of options) {
        for (const p of ["patreon", "youtube"]) o[p] = counts.find((c) => c.option_id === o.id && c.platform === p)?.n ?? 0;
      }
      return {
        id: poll.id,
        question: poll.question,
        closesAt: poll.closes_at,
        closed: isClosed(poll),
        youtubeLink: `${env.SITE_URL}/polls/#yt=${poll.yt_code}`,
        options,
      };
    }),
  );
  return { polls };
}

async function createPoll(env, body) {
  const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const question = text(body.question, 200);
  const labels = (Array.isArray(body.options) ? body.options : []).map((o) => text(o, 120)).filter(Boolean);
  const closesAt = body.closesAt ?? null;
  if (!question || labels.length < 2 || labels.length > 20) throw new HttpError(400, "bad_request");
  if (closesAt !== null && !(Number.isInteger(closesAt) && closesAt > Date.now())) throw new HttpError(400, "bad_date");

  const id = randomId(9);
  const options = labels.map((label) => ({ id: randomId(9), label }));
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO polls (id, question, description, yt_code, created_at, closes_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).bind(id, question, text(body.description, 1000), randomId(), Date.now(), closesAt),
    ...options.map((o, i) =>
      env.DB.prepare("INSERT INTO options (id, poll_id, position, label) VALUES (?, ?, ?, ?)").bind(o.id, id, i, o.label),
    ),
  ]);
  return { id, options };
}

// Clips go first: if that fails the poll is still there, so Delete can be pressed again.
async function deletePoll(env, id) {
  for (const { clip } of await optionsOf(env, id)) if (clip) await deleteClip(env, clip);
  return change(env, "DELETE FROM polls WHERE id = ?", id);
}

async function setClip(env, optionId, clip) {
  const old = await env.DB.prepare("SELECT clip FROM options WHERE id = ?").bind(optionId).first();
  if (old) await env.DB.prepare("UPDATE options SET clip = ? WHERE id = ?").bind(clip, optionId).run();
  const unused = old ? old.clip : clip;
  if (unused) await deleteClip(env, unused);
  if (!old) throw new HttpError(404, "not_found");
  return { clip };
}
