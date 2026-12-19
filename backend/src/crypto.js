// Signed tokens and keyed hashes, all derived from the one APP_SECRET.

const enc = new TextEncoder();

const b64url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const unb64url = (s) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

const key = (secret) => {
  if (!secret || secret.length < 32) throw new Error("APP_SECRET is missing or too short");
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
};

export const randomId = (bytes = 12) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));

// `kind` keeps the uses apart, so e.g. a login state can't be used as a session.
export const hash = async (secret, kind, value) =>
  b64url(await crypto.subtle.sign("HMAC", await key(secret), enc.encode(`hash:${kind}:${value}`)));

export const sign = async (secret, kind, data, ttlMs) => {
  const body = b64url(enc.encode(JSON.stringify({ ...data, exp: Date.now() + ttlMs })));
  const sig = await crypto.subtle.sign("HMAC", await key(secret), enc.encode(`token:${kind}:${body}`));
  return `${body}.${b64url(sig)}`;
};

export const verify = async (secret, kind, token) => {
  const k = await key(secret);
  try {
    const [body, sig] = token.split(".");
    if (!(await crypto.subtle.verify("HMAC", k, unb64url(sig), enc.encode(`token:${kind}:${body}`)))) return null;
    const data = JSON.parse(new TextDecoder().decode(unb64url(body)));
    return data.exp > Date.now() ? data : null;
  } catch {
    return null; // malformed
  }
};

export const decodeJwtPayload = (jwt) => JSON.parse(new TextDecoder().decode(unb64url(jwt.split(".")[1])));
