// "Log in with Patreon" and "Log in with Google".
//
// The browser goes /auth/<provider>/start -> provider -> /auth/<provider>/callback
// -> back to the site with a signed session in the URL fragment.

import { decodeJwtPayload, hash, randomId, sign, verify } from "./crypto.js";

const HOUR = 3600_000;
const COOKIE = "polls_login";

// The *_BASE overrides exist for the local preview, which fakes both providers.
const endpoints = (env) => ({
  patreonAuthorize: `${env.PATREON_BASE ?? "https://www.patreon.com"}/oauth2/authorize`,
  patreonToken: `${env.PATREON_BASE ?? "https://www.patreon.com"}/api/oauth2/token`,
  patreonIdentity: `${env.PATREON_BASE ?? "https://www.patreon.com"}/api/oauth2/v2/identity`,
  googleAuthorize: `${env.GOOGLE_AUTH_BASE ?? "https://accounts.google.com"}/o/oauth2/v2/auth`,
  googleToken: `${env.GOOGLE_TOKEN_BASE ?? "https://oauth2.googleapis.com"}/token`,
});

// Failures the visitor can do something about. The site has the wording for each code.
class LoginError extends Error {}

const redirect = (url, cookie) =>
  new Response(null, {
    status: 302,
    headers: {
      Location: url,
      "Cache-Control": "no-store",
      "Set-Cookie": `${COOKIE}=${cookie}; Path=/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=${cookie ? 600 : 0}`,
    },
  });

export async function start(request, env, provider) {
  const url = new URL(request.url);
  const ep = endpoints(env);
  const browser = randomId(); // ties this login to this browser, via the cookie
  const state = await sign(
    env.APP_SECRET,
    "login",
    {
      provider,
      browser,
      admin: provider === "google" && url.searchParams.get("admin") === "1",
      nonce: (url.searchParams.get("nonce") ?? "").slice(0, 64), // handed back to the page that started it
    },
    10 * 60_000,
  );

  const params = new URLSearchParams({
    response_type: "code",
    client_id: provider === "patreon" ? env.PATREON_CLIENT_ID : env.GOOGLE_CLIENT_ID,
    redirect_uri: `${url.origin}/auth/${provider}/callback`,
    scope: provider === "patreon" ? "identity identity[email]" : "openid email",
    state,
  });
  if (provider === "google") params.set("prompt", "select_account");
  return redirect(`${provider === "patreon" ? ep.patreonAuthorize : ep.googleAuthorize}?${params}`, browser);
}

export async function callback(request, env, provider) {
  const url = new URL(request.url);
  const state = await verify(env.APP_SECRET, "login", url.searchParams.get("state") ?? "");
  const cookie = (request.headers.get("Cookie") ?? "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`))?.[1];
  const page = `${env.SITE_URL}/polls/${state?.admin ? "admin/" : ""}`;
  const back = (result) =>
    redirect(`${page}#${new URLSearchParams({ ...result, nonce: state?.nonce ?? "" })}`, "");

  if (!state || state.provider !== provider || !cookie || cookie !== state.browser) return back({ error: "expired" });
  const code = url.searchParams.get("code");
  if (!code) return back({ error: "cancelled" });

  try {
    const redirectUri = `${url.origin}/auth/${provider}/callback`;
    const who = provider === "patreon" ? await patreonUser(env, code, redirectUri) : await googleUser(env, code, redirectUri);

    if (state.admin) {
      const admins = (env.ADMIN_EMAILS ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
      if (!who.email || !admins.includes(who.email.toLowerCase())) throw new LoginError("not_admin");
      return back({ session: await sign(env.APP_SECRET, "admin", {}, 12 * HOUR) });
    }

    const session = {
      platform: provider === "patreon" ? "patreon" : "youtube",
      voter: await hash(env.APP_SECRET, "voter", `${provider}:${who.id}`),
      email: who.email ? await hash(env.APP_SECRET, "email", normalEmail(who.email)) : null,
    };
    return back({ session: await sign(env.APP_SECRET, "voter", session, 12 * HOUR) });
  } catch (err) {
    if (err instanceof LoginError) return back({ error: err.message });
    console.error(`${provider} login failed: ${err.message}`);
    return back({ error: "failed" });
  }
}

// Gmail ignores dots and anything after a plus, so those are all one inbox.
export function normalEmail(email) {
  let [name, domain] = email.trim().toLowerCase().split("@");
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") name = name.split("+")[0].replaceAll(".", "");
  return `${name}@${domain}`;
}

async function exchange(tokenUrl, fields) {
  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "Sbassbear Polls" },
    body: new URLSearchParams({ grant_type: "authorization_code", ...fields }),
  });
  if (!res.ok) {
    const reason = (await res.json().catch(() => null))?.error; // e.g. invalid_client = wrong keys
    throw new Error(`token exchange returned ${res.status} ${reason ?? ""}`);
  }
  return res.json();
}

async function googleUser(env, code, redirect_uri) {
  const token = await exchange(endpoints(env).googleToken, {
    code,
    redirect_uri,
    client_id: env.GOOGLE_CLIENT_ID,
    client_secret: env.GOOGLE_CLIENT_SECRET,
  });
  // Comes straight from Google over HTTPS, so its signature doesn't need checking.
  const id = decodeJwtPayload(token.id_token);
  if (id.aud !== env.GOOGLE_CLIENT_ID || !id.sub) throw new Error("unexpected id token");
  return { id: id.sub, email: id.email_verified ? id.email : null };
}

async function patreonUser(env, code, redirect_uri) {
  const ep = endpoints(env);
  const token = await exchange(ep.patreonToken, {
    code,
    redirect_uri,
    client_id: env.PATREON_CLIENT_ID,
    client_secret: env.PATREON_CLIENT_SECRET,
  });
  const query = new URLSearchParams({
    include: "memberships.campaign",
    "fields[user]": "email,is_email_verified",
    "fields[member]": "patron_status,currently_entitled_amount_cents,is_free_trial,is_gifted",
  });
  const res = await fetch(`${ep.patreonIdentity}?${query}`, {
    headers: { Authorization: `Bearer ${token.access_token}`, "User-Agent": "Sbassbear Polls" },
  });
  if (!res.ok) throw new Error(`identity returned ${res.status}`);
  const body = await res.json();

  // The creator can't be a patron of their own page, but still gets a vote.
  const isCreator = !!env.PATREON_CREATOR_ID && body.data.id === env.PATREON_CREATOR_ID;
  if (!isCreator && !isPayingPatron(body, env.PATREON_CAMPAIGN_ID)) throw new LoginError("not_paying");
  const user = body.data.attributes;
  return { id: body.data.id, email: user.is_email_verified ? user.email : null };
}

// The campaign check matters: someone can approve extra access that makes Patreon
// list their memberships to other creators too, and those mustn't count.
export function isPayingPatron(identity, campaignId) {
  if (!campaignId) throw new Error("PATREON_CAMPAIGN_ID is not set");
  return (identity.included ?? []).some((m) => {
    if (m.type !== "member" || m.relationships?.campaign?.data?.id !== campaignId) return false;
    const a = m.attributes;
    return a.patron_status === "active_patron" && a.currently_entitled_amount_cents > 0 && !a.is_free_trial && !a.is_gifted;
  });
}
