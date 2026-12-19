// Shared by the voting page and the admin page.

import { API } from "./config.js";

export const $ = (sel) => document.querySelector(sel);

export const el = (tag, attrs = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? "" : v);
  }
  node.append(...kids.filter((kid) => kid != null));
  return node;
};

export const fmtTime = (ms) =>
  new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(ms);

export const clipUrl = (clip) => `${API}/clips/${clip}`;

export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const LOGIN_ERRORS = {
  not_paying: "That Patreon account isn’t a paying member of Sbassbear right now, so it can’t vote.",
  not_admin: "That Google account isn’t an admin.",
  cancelled: "Login cancelled.",
  expired: "That login took too long. Try again.",
  failed: "The login didn’t go through. Try again in a minute.",
};

// A login is started with a random nonce that must come back with the session, so
// nobody can send you a link that signs you in as them.
export function login(provider, { admin = false } = {}) {
  const nonce = crypto.randomUUID();
  sessionStorage.setItem("polls-nonce", nonce);
  location.href = `${API}/auth/${provider}/start?${new URLSearchParams({ nonce, ...(admin && { admin: "1" }) })}`;
}

// Reads what a login or a members-only link left after the # and tidies the address bar.
export function readFragment() {
  const params = new URLSearchParams(location.hash.slice(1));
  if (!["session", "error", "yt"].some((k) => params.has(k))) return {};
  history.replaceState(null, "", location.pathname);
  const out = { code: params.get("yt"), error: params.get("error") };
  if (params.has("session")) {
    const nonce = sessionStorage.getItem("polls-nonce");
    if (nonce && params.get("nonce") === nonce) out.session = params.get("session");
    else out.error = "expired";
  }
  sessionStorage.removeItem("polls-nonce");
  return out;
}

export class ApiError extends Error {}

export async function api(path, { method = "GET", body, session, codes } = {}) {
  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers: {
        ...(session && { Authorization: `Bearer ${session}` }),
        ...(codes?.length && { "X-Poll-Codes": codes.join(",") }),
        ...(body && { "Content-Type": body instanceof Blob ? body.type : "application/json" }),
      },
      body: body instanceof Blob ? body : body && JSON.stringify(body),
    });
  } catch {
    throw new ApiError("offline");
  }
  const data = await res.json().catch(() => ({ error: "server" }));
  if (!res.ok) throw new ApiError(data.error);
  return data;
}
