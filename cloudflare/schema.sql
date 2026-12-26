-- One row per submission; a guest who answers again adds a new row (the admin page counts only their latest).
CREATE TABLE IF NOT EXISTS rsvp (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  family     TEXT,                       -- 'gadimbayli' | 'asadov' (from the ?from= link); NULL = the plain link
  name       TEXT    NOT NULL,
  attending  INTEGER NOT NULL,           -- 1 = gələcək, 0 = gələ bilməyəcək
  guests     INTEGER NOT NULL DEFAULT 0, -- including the guest; 0 when not attending
  comment    TEXT
);
