-- Founder applications are separate from learner accounts until an invitation is redeemed.
CREATE TABLE founder_waitlist (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT NOT NULL,
  name TEXT NOT NULL,
  birth TEXT NOT NULL,
  terms_version TEXT NOT NULL,
  terms_accepted_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  invite_hash TEXT UNIQUE,
  invite_expires_at INTEGER,
  invited_at INTEGER,
  registered_at INTEGER,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL
) STRICT;
CREATE INDEX ix_founder_waitlist_created ON founder_waitlist(created_at DESC);
