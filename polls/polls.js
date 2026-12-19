// The voting page. Who may vote is decided by the backend; this only shows it.

import { $, api, clipUrl, el, fmtTime, login, LOGIN_ERRORS, plural, readFragment } from "./common.js";

const VOTE_ERRORS = {
  closed: "This poll just closed, so that vote didn’t count.",
  need_link: "YouTube members: open this poll’s link in the members-only post to vote.",
  offline: "Couldn’t reach the polls. Check your connection and try again.",
};
const GENERIC = "Something went wrong. Try again in a minute.";

// localStorage can hold anything, so don't trust its shape.
const savedCodes = () => {
  try {
    const codes = JSON.parse(localStorage.getItem("polls-codes"));
    return Array.isArray(codes) ? codes : [];
  } catch {
    return [];
  }
};

let session = localStorage.getItem("polls-session");
let codes = savedCodes();
let polls = [];
const editing = new Set(); // polls where "Change vote" was pressed

const say = (text) => {
  $("#notice").textContent = text ?? "";
  $("#notice").hidden = !text;
};

const setSession = (value) => {
  session = value;
  if (value) localStorage.setItem("polls-session", value);
  else localStorage.removeItem("polls-session");
};

async function load() {
  try {
    const data = await api("/polls", { session, codes });
    if (session && !data.platform) setSession(null); // expired
    polls = data.polls;
    showLogin(data.platform);
    draw();
  } catch {
    $("#polls").replaceChildren(el("p", { class: "quiet", text: VOTE_ERRORS.offline }));
  }
}

function showLogin(platform) {
  $("#login").hidden = !!platform;
  $("#account").hidden = !platform;
  $("#account-name").textContent = platform === "patreon" ? "Logged in with Patreon." : "Logged in with Google.";
  $("#google").hidden = !codes.length;
  $("#google-hint").hidden = !!codes.length;
}

const draw = () =>
  $("#polls").replaceChildren(
    ...(polls.length ? polls.map(pollCard) : [el("p", { class: "quiet", text: "No polls right now. Check back soon." })]),
  );

const status = (poll) => {
  if (poll.closed) return `Closed ${fmtTime(poll.closesAt)}`;
  return poll.closesAt ? `Open until ${fmtTime(poll.closesAt)}` : "Open";
};

function pollCard(poll) {
  const voting = poll.canVote && (!poll.myVote || editing.has(poll.id));
  const showResults = !voting && (poll.closed || poll.myVote);
  return el(
    "article",
    { class: "poll", "aria-labelledby": `q-${poll.id}` },
    el("p", { class: "quiet", text: status(poll) }),
    el("h2", { id: `q-${poll.id}`, text: poll.question }),
    poll.description ? el("p", { class: "poll-desc", text: poll.description }) : null,
    voting ? ballot(poll) : showResults ? results(poll) : choices(poll),
  );
}

// The tiny start time makes iPhones show the first frame instead of a blank box.
const clip = (o) =>
  o.clip
    ? el("video", {
        class: "clip",
        src: `${clipUrl(o.clip)}#t=0.001`,
        controls: true,
        playsinline: true,
        preload: "metadata",
        "aria-label": `Clip for ${o.label}`,
      })
    : null;
const listClass = (name, poll) => (poll.options.some((o) => o.clip) ? `${name} with-clips` : name);

// One clip at a time.
document.addEventListener(
  "play",
  (event) => {
    for (const video of document.querySelectorAll("video")) if (video !== event.target) video.pause();
  },
  true,
);

// Logged out, or without this poll's link: show what's being asked without the controls.
function choices(poll) {
  const list = el("ul", { class: listClass("choices", poll) }, ...poll.options.map((o) => el("li", {}, clip(o), el("span", { text: o.label }))));
  const why = session ? VOTE_ERRORS.need_link : "Log in above to vote and see the results.";
  return el("div", {}, list, el("p", { class: "quiet", text: why }));
}

function ballot(poll) {
  const button = el("button", { class: "pill", type: "submit", text: poll.myVote ? "Save new vote" : "Vote" });
  const error = el("p", { class: "error", role: "alert" });
  const submit = async (event) => {
    event.preventDefault();
    const optionId = new FormData(event.target).get("option");
    button.disabled = true;
    error.textContent = "";
    try {
      const updated = await api(`/polls/${poll.id}/vote`, { method: "POST", body: { optionId }, session, codes });
      polls = polls.map((p) => (p.id === poll.id ? updated : p));
      editing.delete(poll.id);
      draw();
      document.getElementById(`r-${poll.id}`)?.focus();
    } catch (err) {
      if (err.message === "login") {
        setSession(null);
        say("You’ve been logged out. Log in again to vote.");
        load();
        return;
      }
      error.textContent = VOTE_ERRORS[err.message] ?? GENERIC;
      button.disabled = false;
    }
  };
  return el(
    "form",
    { onsubmit: submit },
    el(
      "fieldset",
      { class: listClass("ballot", poll) },
      el("legend", { class: "sr", text: poll.question }),
      ...poll.options.map((o) =>
        el(
          "div",
          {},
          clip(o),
          el(
            "label",
            { class: "option" },
            el("input", { type: "radio", name: "option", value: o.id, required: true, checked: o.id === poll.myVote }),
            el("span", { text: o.label }),
          ),
        ),
      ),
    ),
    button,
    error,
  );
}

function results(poll) {
  const total = poll.options.reduce((sum, o) => sum + o.votes, 0);
  const bars = poll.options.map((o) => {
    const pct = total ? Math.round((o.votes / total) * 100) : 0;
    const fill = el("span", { class: "fill" });
    fill.style.width = `${pct}%`;
    return el(
      "li",
      { class: o.id === poll.myVote ? "result mine" : "result" },
      clip(o),
      el("span", { class: "result-label", text: o.label }),
      o.id === poll.myVote ? el("span", { class: "your-vote", text: "Your vote" }) : null,
      el("span", { class: "result-n", text: `${pct}% (${o.votes})` }),
      el("span", { class: "bar", "aria-hidden": "true" }, fill),
    );
  });
  const change = () => {
    editing.add(poll.id);
    draw();
  };
  return el(
    "div",
    { id: `r-${poll.id}`, class: "results-box", tabindex: "-1" },
    el("ul", { class: listClass("results", poll) }, ...bars),
    el(
      "p",
      { class: "quiet total" },
      plural(total, "vote"),
      poll.canVote ? el("button", { class: "link", type: "button", onclick: change, text: "Change vote" }) : null,
    ),
  );
}

$("#patreon").addEventListener("click", () => login("patreon"));
$("#google").addEventListener("click", () => login("google"));
$("#logout").addEventListener("click", () => {
  setSession(null);
  say(null);
  editing.clear();
  load();
});

function arrive() {
  const arrived = readFragment();
  if (arrived.session) setSession(arrived.session);
  if (arrived.error) say(LOGIN_ERRORS[arrived.error] ?? LOGIN_ERRORS.failed);
  if (arrived.code) {
    codes = [arrived.code, ...codes.filter((c) => c !== arrived.code)].slice(0, 20);
    localStorage.setItem("polls-codes", JSON.stringify(codes));
  }
  load();
}
// Opening a members-only link while already on this page only changes the #.
window.addEventListener("hashchange", arrive);
arrive();
