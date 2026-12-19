// Create polls, watch the results and get each poll's members-only YouTube link.

import { $, api, el, fmtTime, login, LOGIN_ERRORS, readFragment } from "../common.js";

const FORM_ERRORS = {
  bad_request: "A poll needs a question and 2 to 20 options.",
  bad_date: "The closing time has to be in the future.",
};

let session = sessionStorage.getItem("polls-admin"); // gone when the tab closes

const say = (text) => {
  $("#notice").textContent = text ?? "";
  $("#notice").hidden = !text;
};

function logOut(message) {
  session = null;
  sessionStorage.removeItem("polls-admin");
  $("#admin").hidden = true;
  $("#login").hidden = false;
  say(message);
}

// Every admin call goes through here, so an expired login is handled in one place.
async function call(path, options) {
  try {
    return await api(path, { ...options, session });
  } catch (err) {
    if (err.message === "login") logOut("Your login expired. Log in again.");
    throw err;
  }
}

async function load() {
  $("#login").hidden = !!session;
  if (!session) return;
  try {
    const { polls } = await call("/admin/polls");
    $("#admin").hidden = false;
    $("#polls").replaceChildren(...polls.map(pollCard));
  } catch (err) {
    if (err.message !== "login") say("Couldn’t load the polls. Reload to try again.");
  }
}

async function act(path, method = "POST") {
  say(null);
  try {
    await call(path, { method });
    await load();
  } catch (err) {
    if (err.message !== "login") say("That didn’t work. Try again.");
  }
}

// Needs a second press within a few seconds, for things that can't be taken back.
const confirmButton = (label, sure, run) => {
  const button = el("button", { class: "pill", type: "button", text: label });
  let armed = false;
  button.addEventListener("click", () => {
    if (armed) return run();
    armed = true;
    button.textContent = sure;
    setTimeout(() => {
      armed = false;
      button.textContent = label;
    }, 4000);
  });
  return button;
};

function pollCard(poll) {
  const path = `/admin/polls/${poll.id}`;
  const sum = (key) => poll.options.reduce((n, o) => n + o[key], 0);
  const row = (label, p, y) => el("tr", {}, ...[label, p, y, p + y].map((text) => el("td", { text })));
  const copy = el("button", {
    class: "pill",
    type: "button",
    text: "Copy YouTube link",
    onclick: async () => {
      await navigator.clipboard.writeText(poll.youtubeLink);
      copy.textContent = "Copied";
      setTimeout(() => (copy.textContent = "Copy YouTube link"), 2000);
    },
  });
  const until = poll.closesAt ? `Open until ${fmtTime(poll.closesAt)}` : "Open until you close it";
  return el(
    "article",
    { class: "poll" },
    el("p", { class: "quiet", text: poll.closed ? `Closed ${fmtTime(poll.closesAt)}` : until }),
    el("h2", { text: poll.question }),
    el(
      "table",
      {},
      el("thead", {}, el("tr", {}, ...["Option", "Patreon", "YouTube", "Total"].map((text) => el("th", { text, scope: "col" })))),
      el("tbody", {}, ...poll.options.map((o) => row(o.label, o.patreon, o.youtube))),
      el("tfoot", {}, row("All votes", sum("patreon"), sum("youtube"))),
    ),
    poll.closed ? null : el("p", { class: "quiet", text: "Link for the members-only YouTube post:" }),
    poll.closed ? null : el("p", { class: "yt-link", text: poll.youtubeLink }),
    el(
      "div",
      { class: "buttons" },
      poll.closed ? null : copy,
      poll.closed ? null : confirmButton("Replace link", "Old link stops working. Sure?", () => act(`${path}/new-link`)),
      poll.closed
        ? el("button", { class: "pill", type: "button", text: "Reopen", onclick: () => act(`${path}/reopen`) })
        : el("button", { class: "pill", type: "button", text: "Close now", onclick: () => act(`${path}/close`) }),
      confirmButton("Delete", "Delete poll and votes?", () => act(path, "DELETE")),
    ),
  );
}

$("#new-poll").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const data = new FormData(form);
  const button = form.querySelector("[type=submit]");
  $("#form-error").textContent = "";
  button.disabled = true;
  try {
    await call("/admin/polls", {
      method: "POST",
      body: {
        question: data.get("question"),
        description: data.get("description"),
        options: data.get("options").split("\n"),
        closesAt: data.get("closes") ? new Date(data.get("closes")).getTime() : null,
      },
    });
    form.reset();
    await load();
  } catch (err) {
    $("#form-error").textContent = FORM_ERRORS[err.message] ?? "The poll wasn’t published. Try again.";
  } finally {
    button.disabled = false;
  }
});

$("#google").addEventListener("click", () => login("google", { admin: true }));
$("#logout").addEventListener("click", () => logOut());

const arrived = readFragment();
if (arrived.session) {
  session = arrived.session;
  sessionStorage.setItem("polls-admin", session);
}
if (arrived.error) say(LOGIN_ERRORS[arrived.error] ?? LOGIN_ERRORS.failed);
load();
