// Create polls, watch the results and get each poll's members-only YouTube link.

import { $, api, clipUrl, el, fmtTime, login, LOGIN_ERRORS, readFragment } from "../common.js";

const FORM_ERRORS = {
  bad_request: "A poll needs a question and 2 to 20 options.",
  bad_date: "The closing time has to be in the future.",
};

const MAX_OPTIONS = 20;
const MAX_CLIP_MB = 25; // also in backend/src/clips.js
const CLIP_ERRORS = {
  clip_type: "That file isn’t an MP4 or WebM video.",
  clip_size: `That clip is over ${MAX_CLIP_MB} MB. Export a smaller one.`,
  clip_unplayable: "Your browser can’t play that clip. Export it as an H.264 MP4.",
  clip_storage: "Cloudflare wouldn’t save the clip. The free space or daily limit may be used up, so delete old polls or try tomorrow.",
  offline: "The upload was interrupted. Check your connection and try again.",
};
const CLIP_FAILED = "The clip didn’t upload. Try again.";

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
const confirmButton = (label, sure, run, look = "pill") => {
  const button = el("button", { class: look, type: "button", text: label });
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

/* ---------- clips ---------- */

// Returns an error code, or null if the clip is fine to upload.
async function clipProblem(file) {
  if (!["video/mp4", "video/webm"].includes(file.type)) return "clip_type";
  if (file.size > MAX_CLIP_MB * 1024 * 1024) return "clip_size";
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  const plays = await new Promise((done) => {
    video.onloadeddata = () => done(video.videoWidth > 0); // 0 = sound only
    video.onerror = () => done(false);
    video.muted = true;
    video.preload = "auto";
    video.src = url;
  });
  URL.revokeObjectURL(url);
  return plays ? null : "clip_unplayable";
}

const uploadClip = (optionId, file) => call(`/admin/options/${optionId}/clip`, { method: "PUT", body: file });

// Add, replace or remove a clip on a poll that's already up.
function clipTools(option) {
  const file = el("input", {
    type: "file",
    accept: "video/mp4,video/webm",
    hidden: true,
    onchange: async () => {
      const picked = file.files[0];
      file.value = ""; // so picking the same file again still counts
      if (!picked) return;
      say(null);
      pick.disabled = true;
      pick.textContent = "Uploading…";
      try {
        const problem = await clipProblem(picked);
        if (problem) throw new Error(problem);
        await uploadClip(option.id, picked);
        await load();
      } catch (err) {
        pick.disabled = false;
        pick.textContent = label;
        if (err.message !== "login") say(`${option.label}: ${CLIP_ERRORS[err.message] ?? CLIP_FAILED}`);
      }
    },
  });
  const label = option.clip ? "Replace clip" : "Add clip";
  const pick = el("button", { class: "link", type: "button", text: label, onclick: () => file.click() });
  return el(
    "div",
    { class: "clip-tools" },
    option.clip ? el("a", { class: "link", href: clipUrl(option.clip), target: "_blank", text: "Watch clip" }) : null,
    pick,
    option.clip
      ? confirmButton("Remove clip", "Remove it?", () => act(`/admin/options/${option.id}/clip`, "DELETE"), "link")
      : null,
    file,
  );
}

/* ---------- polls ---------- */

function pollCard(poll) {
  const path = `/admin/polls/${poll.id}`;
  const sum = (key) => poll.options.reduce((n, o) => n + o[key], 0);
  const row = (label, p, y, tools) =>
    el("tr", {}, el("td", {}, label, tools), ...[p, y, p + y].map((text) => el("td", { text })));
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
      el("tbody", {}, ...poll.options.map((o) => row(o.label, o.patreon, o.youtube, clipTools(o)))),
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

/* ---------- new poll ---------- */

function addOption() {
  const n = $("#options").querySelectorAll(".option-row").length + 1;
  const error = el("p", { class: "error", role: "alert" });
  const text = el("input", { name: "option", maxlength: "120", required: n <= 2, "aria-label": `Option ${n}` });
  const file = el("input", {
    type: "file",
    accept: "video/mp4,video/webm",
    "aria-label": `Clip for option ${n} (optional)`,
    onchange: async () => {
      error.textContent = "";
      const picked = file.files[0];
      const problem = picked && (await clipProblem(picked));
      if (!problem || file.files[0] !== picked) return;
      file.value = "";
      error.textContent = CLIP_ERRORS[problem];
    },
  });
  // Enter moves on to the next option instead of publishing a half-written poll.
  text.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    const row = text.closest(".option-row");
    if (!row.nextElementSibling) addOption();
    row.nextElementSibling?.querySelector("input").focus();
  });
  $("#options").append(el("div", { class: "option-row" }, el("div", { class: "field" }, text), file, error));
  $("#add-option").hidden = n >= MAX_OPTIONS;
  return text;
}

function resetOptions() {
  for (const row of $("#options").querySelectorAll(".option-row")) row.remove();
  for (let i = 0; i < 3; i++) addOption();
}
resetOptions();
$("#add-option").addEventListener("click", () => addOption().focus());

$("#new-poll").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const data = new FormData(form);
  const button = form.querySelector("[type=submit]");
  $("#form-error").textContent = "";
  say(null);
  const entries = [...$("#options").querySelectorAll(".option-row")]
    .map((row) => ({ label: row.querySelector("[name=option]").value.trim(), file: row.querySelector("[type=file]").files[0] }))
    .filter((entry) => entry.label || entry.file);
  if (entries.some((entry) => !entry.label)) {
    $("#form-error").textContent = "Every clip needs some text next to it.";
    return;
  }
  button.disabled = true;
  button.textContent = "Publishing…";
  try {
    const { options } = await call("/admin/polls", {
      method: "POST",
      body: {
        question: data.get("question"),
        description: data.get("description"),
        options: entries.map((entry) => entry.label),
        closesAt: data.get("closes") ? new Date(data.get("closes")).getTime() : null,
      },
    });
    // From here the poll is up, so a clip that fails can be added from the list below.
    const uploads = entries.map((entry, i) => ({ ...entry, id: options[i].id })).filter((entry) => entry.file);
    const failed = [];
    for (const [i, entry] of uploads.entries()) {
      button.textContent = `Uploading clip ${i + 1} of ${uploads.length}…`;
      await uploadClip(entry.id, entry.file).catch((err) => failed.push(`${entry.label}: ${CLIP_ERRORS[err.message] ?? CLIP_FAILED}`));
    }
    form.reset();
    resetOptions();
    await load();
    if (failed.length && session) say(`The poll is up, but add these clips again below. ${failed.join(" ")}`);
  } catch (err) {
    $("#form-error").textContent = FORM_ERRORS[err.message] ?? "The poll wasn’t published. Try again.";
  } finally {
    button.disabled = false;
    button.textContent = "Publish poll";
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
