// sbassbear.com: fills the page from data/feed.js (rebuilt on a schedule by
// scripts/update-feed.mjs) and data/bandcamp.js (edited by hand). They're
// plain scripts, not fetched JSON, so the page also works opened from disk.
// Everything degrades: with no data the page keeps its static players, and the
// YouTube screen keeps a playlist embed that always shows the newest uploads.

const $ = (sel) => document.querySelector(sel);

const fmtDate = (iso, opts = { month: "long", day: "numeric", year: "numeric" }) =>
  new Intl.DateTimeFormat("en-US", opts).format(new Date(iso));

const el = (tag, attrs = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "text") node.textContent = v;
    else node.setAttribute(k, v === true ? "" : v);
  }
  node.append(...kids);
  return node;
};

const icon = (name) => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#i-${name}`); // sprite is inline in index.html
  svg.append(use);
  return svg;
};

const pill = (href, iconName, label) =>
  el("a", { class: "pill", href, rel: "noopener" }, icon(iconName), label);

const norm = (s) => s.toLowerCase().replace(/\(.*?\)|[^a-z0-9]+/g, "");

/* ---------- featured releases ---------- */

const SPOTIFY_ARTIST = "https://open.spotify.com/artist/2hfYdZyEw0SV7NcpXVr0ZB";
const BADGE_COLOURS = ["--maroon", "--teal", "--indigo", "--mauve"]; // one logo tile colour per block

const byTitle = (list, title) => list?.find((x) => norm(x.title) === norm(title));

// Spotify has no public lookup, so its links come from the hand-edited data/releases.js.
// Before release: the pre-save link if there is one, else "Follow" (followers get it in Release Radar).
// After release: the album link if there is one, else the artist page, which shows the newest release first.
function spotifyPill(release, upcoming, spotify) {
  const entry = Object.entries(spotify ?? {}).find(([title]) => norm(title) === norm(release.title))?.[1] ?? {};
  if (upcoming) {
    return entry.presave
      ? pill(entry.presave, "spotify", "Pre-save on Spotify")
      : pill(SPOTIFY_ARTIST, "spotify", "Follow on Spotify");
  }
  return pill(entry.album || SPOTIFY_ARTIST, "spotify", "Listen on Spotify");
}

function releaseBlock(r, { isNewest, index, bandcamp, spotify }) {
  // Checked in the visitor's browser, so a block flips on release day even between rebuilds.
  const upcoming = r.released ? new Date(r.released) > new Date() : false;
  const node = $("#release-tpl").content.firstElementChild.cloneNode(true);
  const q = (sel) => node.querySelector(sel);

  q(".release-when").textContent = upcoming
    ? `Out ${fmtDate(r.released, { month: "long", day: "numeric" })}`
    : isNewest ? "Newest release" : "Out now";
  q(".release-when").style.background = `var(${BADGE_COLOURS[index % BADGE_COLOURS.length]})`;
  q(".release-title").textContent = r.title;
  q(".release-kind").textContent = upcoming
    ? `${r.kind}. Pre-save it now so it lands in your library on release day.`
    : r.released ? `${r.kind}, released ${fmtDate(r.released)}.` : r.kind;

  const links = q(".release-links");
  links.append(spotifyPill(r, upcoming, spotify));
  if (r.url) links.append(pill(r.url, "applemusic", upcoming ? "Pre-add on Apple Music" : "Listen on Apple Music"));
  const bc = byTitle(bandcamp, r.title);
  if (bc) links.append(pill(bc.url, "bandcamp", "Buy on Bandcamp"));

  const art = q(".release-art");
  if (r.art) {
    art.src = r.art;
    art.alt = `${r.title} cover art`;
  } else {
    art.remove();
  }
  return node;
}

function renderReleases(apple, bandcamp, cfg) {
  const list = [];
  if (apple?.[0]) list.push(apple[0]);
  for (const title of cfg?.pinned ?? []) {
    if (list.some((r) => norm(r.title) === norm(title))) continue; // already shown as the newest
    // Prefer Apple's data (date, cover, link); fall back to the Bandcamp list for anything not on Apple Music.
    const a = byTitle(apple, title);
    const b = byTitle(bandcamp, title);
    if (a) list.push(a);
    else if (b) list.push({ title: b.title, kind: b.type === "album" ? "Album" : "Single", art: b.art });
  }
  $("#releases").append(
    ...list.map((r, index) => releaseBlock(r, { isNewest: index === 0 && r === apple?.[0], index, bandcamp, spotify: cfg?.spotify }))
  );
}

/* ---------- Bandcamp shelf ---------- */

// Always the compact 120px player: the track list version scrolls inside its frame
// (with a scrollbar in Firefox). Albums still get prev/next buttons.
const bandcampSrc = (item) =>
  `https://bandcamp.com/EmbeddedPlayer/${item.type}=${item.id}/size=large/bgcol=333333/linkcol=14cfe0/tracklist=false/artwork=small/transparent=true/`;

function loadBandcamp(frame, item) {
  frame.src = bandcampSrc(item);
  frame.title = `Bandcamp player: ${item.title}`;
}

function renderShelf(items) {
  if (!items?.length) return;
  const shelf = $("#shelf");
  const frame = $("#bandcamp-embed");
  const start = 0; // newest release
  const buttons = items.map((item, i) => {
    const b = el(
      "button",
      { type: "button", "aria-pressed": i === start ? "true" : "false", title: item.title, "aria-label": item.title },
      el("img", { src: item.art.replace(/_16\.jpg$/, "_2.jpg"), alt: "", width: 175, height: 175, loading: "lazy" })
    );
    b.addEventListener("click", () => {
      buttons.forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      loadBandcamp(frame, item);
    });
    shelf.append(el("li", {}, b));
    return b;
  });
  loadBandcamp(frame, items[start]);
}

/* ---------- YouTube ---------- */

const thumb = (id, size) => `https://i.ytimg.com/vi/${id}/${size}.jpg`;

function facade(video) {
  const img = el("img", { src: thumb(video.id, "maxresdefault"), alt: "", decoding: "async" });
  // maxresdefault is missing for some uploads; YouTube then serves a 120px grey placeholder.
  img.addEventListener("load", () => {
    if (img.naturalWidth < 200) img.src = thumb(video.id, "hqdefault");
  });
  img.addEventListener("error", () => (img.src = thumb(video.id, "hqdefault")), { once: true });
  const play = el("span", { class: "play" }, icon("play"));
  const btn = el("button", { class: "facade", type: "button", "aria-label": `Play ${video.title}` }, img, play);
  btn.addEventListener("click", () => playVideo(video));
  return btn;
}

function iframe(video) {
  return el("iframe", {
    src: `https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1&rel=0`,
    title: video.title,
    referrerpolicy: "strict-origin-when-cross-origin",
    allow: "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share",
    allowfullscreen: true,
  });
}

function showVideo(video, autoplay) {
  $("#screen").replaceChildren(autoplay ? iframe(video) : facade(video));
  $("#now-title").textContent = video.title;
  $("#now-date").textContent = fmtDate(video.published);
  $("#now").hidden = false;
  document.querySelectorAll("#vlist button").forEach((b) => {
    b.setAttribute("aria-current", String(b.dataset.id === video.id));
  });
}

function playVideo(video) {
  showVideo(video, true);
}

function renderList(list) {
  const vlist = $("#vlist");
  vlist.replaceChildren(
    ...list.slice(0, 6).map((v) => {
      const b = el(
        "button",
        { type: "button", "data-id": v.id },
        el("img", { src: thumb(v.id, "mqdefault"), alt: "", width: 320, height: 180, loading: "lazy" }),
        el("span", {}, el("span", { class: "v-title", text: v.title }), el("span", { class: "v-date", text: fmtDate(v.published) }))
      );
      b.addEventListener("click", () => {
        playVideo(v);
        if (window.matchMedia("(max-width: 860px)").matches) {
          $("#screen").scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
      return el("li", {}, b);
    })
  );
  vlist.hidden = false;
  showVideo(list[0], false);
}

function renderWatch(feed) {
  const lists = { videos: feed?.videos ?? [], streams: feed?.streams ?? [] };
  if (!lists.videos.length) return; // keep the static "newest uploads" playlist embed

  renderList(lists.videos);
  if (!lists.streams.length) return;

  const tabs = [...document.querySelectorAll("#tabs [role=tab]")];
  const select = (tab) => {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
    });
    $("#watch-panel").setAttribute("aria-labelledby", tab.id);
    renderList(lists[tab.dataset.list]);
  };
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => select(t));
    t.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      const next = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
      next.focus();
      select(next);
    });
  });
  $("#tabs").hidden = false;
}

/* ---------- go ---------- */

$("#year").textContent = new Date().getFullYear();

{
  const feed = window.SBB_FEED ?? null; // missing if data/feed.js hasn't been generated
  const bandcamp = window.SBB_BANDCAMP ?? null;
  renderReleases(feed?.apple, bandcamp, window.SBB_RELEASES);
  renderShelf(bandcamp);
  renderWatch(feed);
}
