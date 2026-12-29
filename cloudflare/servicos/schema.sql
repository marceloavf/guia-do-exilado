-- Services tab database (Cloudflare D1). Paste into the D1 console once; safe to run again.
-- Times are milliseconds since 1970 (UTC).

CREATE TABLE IF NOT EXISTS users (
  discord_id    TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'ok',     -- ok | banned
  ban_reason    TEXT,
  rep_total     INTEGER NOT NULL DEFAULT 0,     -- distinct voters (latest vouch of each)
  rep_good      INTEGER NOT NULL DEFAULT 0,     -- of those, 4 or 5 stars
  rep_sum       INTEGER NOT NULL DEFAULT 0,     -- sum of their stars
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS links (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  discord_id    TEXT NOT NULL REFERENCES users(discord_id),
  character     TEXT NOT NULL,
  character_key TEXT NOT NULL,                  -- lower-case: one owner per character
  account       TEXT NOT NULL,
  league        TEXT NOT NULL,
  verified_at   INTEGER,
  verified_by   TEXT,
  created_at    INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS links_character ON links(character_key);
CREATE INDEX IF NOT EXISTS links_user ON links(discord_id);

CREATE TABLE IF NOT EXISTS services (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  link_id       INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
  discord_id    TEXT NOT NULL,
  kind          TEXT NOT NULL DEFAULT 'service', -- service | sell
  type          TEXT NOT NULL,                  -- category, depends on kind (see API.md)
  title         TEXT NOT NULL,
  price         TEXT NOT NULL DEFAULT '',       -- unused since migrate-003
  amount        REAL,                           -- price, per unit for sell
  currency      TEXT,                           -- exalted | chaos | divine | mirror
  qty           INTEGER,                        -- sell only
  min_qty       INTEGER,                        -- sell only
  eta           TEXT,                           -- service only: 15m | 30m | 1h | deal
  needs         TEXT,                           -- service only
  days          INTEGER,                        -- schedule: weekday bit mask, bit 0 = Sunday
  from_min      INTEGER,                        -- schedule: minutes of the day, owner's time
  to_min        INTEGER,                        -- to_min < from_min crosses midnight
  tz            INTEGER,                        -- owner's offset, minutes east of UTC
  details       TEXT NOT NULL DEFAULT '',
  league        TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  post_channel  TEXT,                           -- Discord card of the ad, deleted with it
  post_message  TEXT
);
-- The list sorts by expiry (last posted or renewed first): this index lets it stop after LIST_MAX rows instead of reading every ad.
CREATE INDEX IF NOT EXISTS services_list ON services(league, kind, expires_at);
CREATE INDEX IF NOT EXISTS services_user ON services(discord_id);

CREATE TABLE IF NOT EXISTS requests (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  service_id    INTEGER,
  provider_id   TEXT NOT NULL,
  requester_id  TEXT NOT NULL,
  character     TEXT NOT NULL,
  title         TEXT NOT NULL,
  qty           INTEGER,                        -- sell: how many were asked for
  created_at    INTEGER NOT NULL,
  vouched       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS requests_requester ON requests(requester_id, created_at);
CREATE INDEX IF NOT EXISTS requests_provider ON requests(provider_id);
CREATE INDEX IF NOT EXISTS requests_old ON requests(vouched, created_at);

CREATE TABLE IF NOT EXISTS vouches (
  request_id    INTEGER PRIMARY KEY REFERENCES requests(id),
  provider_id   TEXT NOT NULL,
  voter_id      TEXT NOT NULL,
  stars         INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
  text          TEXT NOT NULL DEFAULT '',
  source        TEXT NOT NULL,                  -- app | discord
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS vouches_provider ON vouches(provider_id);
CREATE INDEX IF NOT EXISTS vouches_voter ON vouches(provider_id, voter_id, created_at);
CREATE INDEX IF NOT EXISTS vouches_by ON vouches(voter_id);
-- Daily vouch cap per provider.
CREATE INDEX IF NOT EXISTS vouches_recent ON vouches(provider_id, created_at);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash    TEXT PRIMARY KEY,
  discord_id    TEXT NOT NULL,
  expires_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(discord_id);

CREATE TABLE IF NOT EXISTS oauth_states (
  state         TEXT PRIMARY KEY,
  challenge     TEXT,                           -- null when the link started from Discord
  discord_id    TEXT,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS oauth_states_created ON oauth_states(created_at);

CREATE TABLE IF NOT EXISTS verify_codes (
  code          TEXT PRIMARY KEY,
  link_id       INTEGER NOT NULL,
  staff_id      TEXT NOT NULL,
  expires_at    INTEGER NOT NULL,
  claimant_id   TEXT,                           -- set when the check hands someone else's unverified link to this person
  account       TEXT
);

-- Daily caps per person (or hashed IP), and the Discord cards still to delete: 'card:<channel>/messages/<id>', count = tries.
CREATE TABLE IF NOT EXISTS limits (
  discord_id    TEXT NOT NULL,
  day           TEXT NOT NULL,                  -- YYYY-MM-DD (UTC)
  kind          TEXT NOT NULL,
  count         INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (discord_id, day, kind)
);

-- Guides and builds sent from the app.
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

-- What the owner took off the air, for the copies that come inside the app.
CREATE TABLE IF NOT EXISTS content_gone (
  slug          TEXT PRIMARY KEY
);
