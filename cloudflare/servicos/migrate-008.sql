-- Run once before publishing the Worker that keeps what was taken down; safe to run again.
-- What the owner took off the air, for the copies that come inside the app.
CREATE TABLE IF NOT EXISTS content_gone (
  slug          TEXT PRIMARY KEY
);
