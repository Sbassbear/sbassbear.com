# sbassbear.com

Static one-page site for Sbassbear. Plain HTML/CSS/JS with no build step and no npm dependencies.

## What updates itself, and what you edit

| Section | Source | Updates |
|---|---|---|
| Watch: Videos | YouTube RSS for the channel's long-form uploads (playlist `UULF…`, so no Shorts and no streams) | Automatically |
| Watch: Streams | YouTube RSS for past live streams (playlist `UULV…`) | Automatically |
| Listen: newest release (first featured block) | Apple's public iTunes lookup API for artist `1586467075`: title, date, cover, Apple link | Automatically |
| Listen: pinned releases (more featured blocks, e.g. Fever Dream Radio) | `pinned` in `data/releases.js` | **By hand** |
| Spotify "Top tracks" | Spotify's artist embed | Spotify updates it |
| Bandcamp shelf + player | `data/bandcamp.js` | **By hand** (see below) |
| Spotify pre-save / album buttons on featured releases | `spotify` in `data/releases.js` | **By hand** (see below) |
| Links (Patreon, merch, socials, platforms) | `index.html` | By hand |

`scripts/update-feed.mjs` fetches the automatic sources into `data/feed.js`. No API keys are involved. If a source fails, the last good data is kept. If the feed is missing entirely, the Watch section falls back to a YouTube playlist embed that still always shows the newest uploads.

### Featured releases and their Spotify links

The Listen section starts with one block per featured release: the newest release, picked automatically, then each title in `pinned` in `data/releases.js`, in order. To feature another album, add its title there, exactly as Apple Music shows it.

Spotify has no public lookup, so paste each release's links under `spotify` in the same file, again under the Apple Music title:

- `presave`: the Countdown Page link from Spotify for Artists (`open.spotify.com/prerelease/...`). It shows as **Pre-save on Spotify** until release day. Without one, the button says **Follow on Spotify** and goes to the artist page.
- `album` (optional): the album link once it's out.

On release day the section flips by itself (the date is checked in the visitor's browser): Apple Music's button becomes **Listen on Apple Music**, since the pre-add link is the album's permanent link, and the badge changes from "Out <date>" to "Newest release". Spotify's button becomes **Listen on Spotify**, going to `album` if you've added it, otherwise to the artist page, which shows the newest release first. A Countdown Page link doesn't turn into the album link: the Fever Dream Radio pre-save link still shows its old countdown page.

### Adding a new Bandcamp release

Bandcamp has no public feed, so add new releases to the **top** of the list in `data/bandcamp.js`:

```js
{
  "type": "album",
  "id": "1234567890",
  "title": "Game Grumps Remixes 6",
  "url": "https://sbassbear.bandcamp.com/album/game-grumps-remixes-6",
  "art": "https://f4.bcbits.com/img/a0000000000_16.jpg"
}
```

- `type` is `album` or `track`.
- To get `id`, open the release on Bandcamp, click **Share / Embed**, then **Embed this album**. The id is the number in `album=…` (or `track=…`) in the embed code.
- To get `art`, right-click the cover on the release page, copy the image address, and change the ending to `_16.jpg`.

## Preview locally

```sh
node scripts/update-feed.mjs        # refresh data/feed.js
python -m http.server 8471          # then open http://127.0.0.1:8471
```

You can also just double-click `index.html`: icons and data are inlined or loaded as plain scripts so the page works from disk. YouTube videos won't play that way (YouTube refuses pages opened from disk), so use the local server to test playback.

## Hosting (GitHub Pages)

`.github/workflows/deploy.yml` deploys the site on every push to `main`, every 3 hours, and when you run it by hand from the Actions tab. Each run fetches a fresh feed first. Setup:

1. Put this folder in its own GitHub repository, with the folder's contents at the repo root so `.github/workflows` sits at the top level.
2. In the repo, go to **Settings > Pages > Build and deployment** and set **Source** to **GitHub Actions**.
3. Push. The first deploy publishes to `https://<user>.github.io/<repo>/` until the domain is connected.
4. Connect the domain. At your registrar, set these records for `sbassbear.com`:
   - `A` records: `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - `AAAA` records (optional): `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`, `2606:50c0:8003::153`
   - `CNAME` for `www`: `sbassbear.github.io`

   Then in **Settings > Pages**, enter `sbassbear.com` as the custom domain (the `CNAME` file already says so). Once the certificate is issued, tick **Enforce HTTPS**.

GitHub pauses scheduled workflows in public repos after 60 days without repository activity. If nothing has been pushed in two months, the videos stop updating until you push something or re-enable the workflow in the Actions tab.

## Design

The design comes from the Sbassbear logo (the round bear logo):

- The logo is the hero image (`assets/logo-720/1100/1600.webp`, trimmed and resized from the 4500 px PNG).
- The tagline is set in Inter Tight, a plain corporate sans, deadpan-serious on purpose. The Patreon/Merch names use Caveat Brush, close to the logo's hand lettering. Section headings are plain Bricolage Grotesque.
- `assets/nebula.jpg` is cut from inside the bear. It's the fill for anything that's hovered or selected.
- Colours are defined at the top of `styles.css`, sampled from the logo's tiles.

If you re-export the logo, regenerate the three `.webp` sizes at the same file names.

## Files

```
index.html               page markup and every hand-edited link
styles.css               design: logo palette, tile headings, nebula fills
app.js                   fills the page from data/*.js
data/feed.js             generated by scripts/update-feed.mjs
data/bandcamp.js         hand-edited Bandcamp discography
data/releases.js         hand-edited featured releases + Spotify links
assets/                  logo, round bear icon, nebula texture, share image
scripts/update-feed.mjs  feed fetcher (Node 18+)
polls/                   voting page, poll admin page and their privacy policy
backend/                 poll logins and vote storage on Cloudflare, see backend/README.md
CNAME, .nojekyll         GitHub Pages settings
```

Brand icons (inlined at the top of `index.html`) are from Simple Icons (CC0).
