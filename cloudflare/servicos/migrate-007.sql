-- Guides and builds sent from the app. Run once before publishing the Worker that has /v1/content; safe to run again.
CREATE TABLE IF NOT EXISTS creators (
  discord_id    TEXT PRIMARY KEY,
  slug          TEXT NOT NULL,                  -- public id: never the Discord one
  name          TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'community', -- partner | community
  twitch        TEXT NOT NULL DEFAULT '',
  youtube       TEXT NOT NULL DEFAULT '',
  updated_at    INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS creators_slug ON creators(slug);

CREATE TABLE IF NOT EXISTS content (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  slug          TEXT NOT NULL,                  -- public id, kept forever: the players' favourites use it
  owner_id      TEXT NOT NULL,
  kind          TEXT NOT NULL,                  -- guide | build
  state         TEXT NOT NULL,                  -- pending | returned | clear (nothing waiting)
  body          TEXT NOT NULL,                  -- last version sent (JSON, already checked)
  hash          TEXT NOT NULL,                  -- SHA-256 of body, in hex
  title         TEXT NOT NULL,
  message       TEXT NOT NULL DEFAULT '',       -- from the creator to the reviewer
  note          TEXT NOT NULL DEFAULT '',       -- from the reviewer to the creator
  live_body     TEXT,                           -- version on the air; null = not published
  live_hash     TEXT,
  live_meta     TEXT,                           -- its entry in the public index
  live_sha      TEXT,                           -- its file on GitHub, once uploaded
  live_at       INTEGER,
  approved_by   TEXT,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS content_slug ON content(slug);
CREATE INDEX IF NOT EXISTS content_owner ON content(owner_id, updated_at);
CREATE INDEX IF NOT EXISTS content_queue ON content(state, updated_at);

CREATE TABLE IF NOT EXISTS content_images (
  content_id    INTEGER NOT NULL,
  hash          TEXT NOT NULL,                  -- SHA-256 of the file, in hex
  data          TEXT NOT NULL,                  -- WebP in base64
  sha           TEXT,                           -- its file on GitHub, once uploaded
  PRIMARY KEY (content_id, hash)
);

-- An approval asked for in the app, waiting for the click on Discord.
CREATE TABLE IF NOT EXISTS content_approvals (
  code          TEXT PRIMARY KEY,
  content_id    INTEGER NOT NULL,
  hash          TEXT NOT NULL,
  expires_at    INTEGER NOT NULL
);

-- One row. seq grows with every change of what is on the air; done_seq is the last one that reached GitHub.
CREATE TABLE IF NOT EXISTS content_feed (
  id            INTEGER PRIMARY KEY CHECK (id = 1),
  seq           INTEGER NOT NULL DEFAULT 0,
  done_seq      INTEGER NOT NULL DEFAULT 0,
  lock_until    INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO content_feed (id) VALUES (1);
