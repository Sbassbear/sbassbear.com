CREATE TABLE IF NOT EXISTS polls (
  id TEXT PRIMARY KEY,
  question TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  yt_code TEXT NOT NULL,         -- secret in the members-only YouTube link
  created_at INTEGER NOT NULL,   -- all times are ms since 1970
  closes_at INTEGER              -- NULL = open until closed by hand
);

CREATE TABLE IF NOT EXISTS options (
  id TEXT PRIMARY KEY,
  poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  label TEXT NOT NULL,
  clip TEXT                      -- name of its video clip in KV, see src/clips.js
);
CREATE INDEX IF NOT EXISTS options_by_poll ON options (poll_id, position);

-- voter and email are keyed hashes, never the real account id or address.
-- The two unique rules are what enforce one vote per person.
CREATE TABLE IF NOT EXISTS votes (
  id INTEGER PRIMARY KEY,
  poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
  option_id TEXT NOT NULL REFERENCES options(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('patreon', 'youtube')),
  voter TEXT NOT NULL,
  email TEXT,
  updated_at INTEGER NOT NULL,
  UNIQUE (poll_id, voter),
  UNIQUE (poll_id, email)
);
