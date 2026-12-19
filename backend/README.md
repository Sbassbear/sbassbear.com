# Polls backend

Runs the logins and stores the votes for [sbassbear.com/polls](https://sbassbear.com/polls/). The pages themselves are in `../polls` and stay on GitHub Pages. This part is a Cloudflare Worker with a D1 database.

## Who can vote

| | Checked by | One vote per |
|---|---|---|
| Patrons | Patreon says they're an active paying member (free members, free trials, gifted and declined memberships don't count) | Patreon account |
| YouTube members | They opened the poll's link from the members-only post | Google account |

The creator's own Patreon account can vote too (`PATREON_CREATOR_ID` in `wrangler.jsonc`).

Someone who uses the same email on both gets one vote. With different emails they can vote twice.

The database holds keyed hashes of account IDs and emails, never the real ones.

## Try it locally

```sh
cd backend
npm install
npm run preview    # pretend logins, nothing leaves this computer
npm test
```

## First-time setup

Run these in this folder. Cloudflare account first, because the other two need its address.

1. **Cloudflare.** Make a free account, then:
   ```sh
   npx wrangler login
   npx wrangler d1 create sbassbear-polls
   npx wrangler kv namespace create sbassbear-polls-clips
   ```
   Put the `database_id` and the namespace `id` they print in `wrangler.jsonc`, then:
   ```sh
   npx wrangler d1 execute sbassbear-polls --remote --file schema.sql
   npm run deploy
   ```
   The deploy prints the backend's address, like `https://sbassbear-polls.NAME.workers.dev`. Put it in `live` in `../polls/config.js`.

2. **Patreon.** Create a client (API version 2) at <https://www.patreon.com/portal/registration/register-clients>, logged in as the Sbassbear creator account. It has to be that account, because Patreon only reports memberships to the client's owner.
   - Redirect URI: `https://sbassbear-polls.NAME.workers.dev/auth/patreon/callback`
   - Put the campaign's ID in `PATREON_CAMPAIGN_ID` in `wrangler.jsonc`. Patron logins fail until it's set.
   - Put the creator's Patreon user ID in `PATREON_CREATOR_ID`, so that account can vote too.

3. **Google.** At <https://console.cloud.google.com/>, make a project, set up the OAuth consent screen (External, then publish it so it isn't limited to test users), and create an OAuth client of type "Web application".
   - Authorized redirect URI: `https://sbassbear-polls.NAME.workers.dev/auth/google/callback`

4. **Secrets.** Each command asks for the value, so nothing ends up in a file:
   ```sh
   npx wrangler secret put PATREON_CLIENT_ID
   npx wrangler secret put PATREON_CLIENT_SECRET
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   npx wrangler secret put ADMIN_EMAILS     # Google address(es) allowed into the admin page, comma-separated
   npx wrangler secret put APP_SECRET       # any random text of 32+ characters
   ```
   Don't change `APP_SECRET` while a poll is open: everyone would count as a new voter.

5. `npm run deploy` again, then push the site.

## Running a poll

1. Create it at `sbassbear.com/polls/admin/`.
2. Post `sbassbear.com/polls/` on Patreon.
3. Copy the poll's YouTube link into a **members-only** post. If it leaks, press **Replace link** and edit the post. Votes already cast stay.

The voting page shows the 10 newest polls and the admin page the 20 newest. Polls can't be edited, so delete and recreate one to fix a typo. Clips are the exception: add, replace or remove them at any time from the poll's entry on the admin page.

## Clips

Each option can have a video clip: MP4 (H.264) or WebM, up to 25 MB. They're stored in Cloudflare KV, where the free plan has 1 GB in total. Deleting a poll deletes its clips. Anyone who can see a poll can watch its clips.
