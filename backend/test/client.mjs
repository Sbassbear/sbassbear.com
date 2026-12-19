// Does what the browser does, for the tests and for filling the preview with a sample poll.

export const API = "http://127.0.0.1:8787";

export async function logIn(provider, name, { admin = false, dropCookie = false } = {}) {
  const started = await fetch(`${API}/auth/${provider}/start?nonce=n1${admin ? "&admin=1" : ""}`, { redirect: "manual" });
  const asked = new URL(started.headers.get("location"));
  const back = new URL(asked.searchParams.get("redirect_uri"));
  back.search = new URLSearchParams({ code: name, state: asked.searchParams.get("state") });
  const cookie = started.headers.get("set-cookie").split(";")[0];
  const done = await fetch(back, { redirect: "manual", headers: dropCookie ? {} : { Cookie: cookie } });
  const landed = new URL(done.headers.get("location"));
  return { page: landed.origin + landed.pathname, asked, ...Object.fromEntries(new URLSearchParams(landed.hash.slice(1))) };
}

export async function call(path, { method = "GET", session, codes, body } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      ...(session && { Authorization: `Bearer ${session}` }),
      ...(codes && { "X-Poll-Codes": codes }),
    },
    body: body instanceof Blob ? body : body && JSON.stringify(body),
  });
  return { status: res.status, headers: res.headers, ...(await res.json()) };
}
