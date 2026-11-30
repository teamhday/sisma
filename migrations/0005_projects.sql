CREATE TABLE IF NOT EXISTS projects (
  slug TEXT PRIMARY KEY,
  stage TEXT NOT NULL CHECK (stage IN ('completed', 'active', 'planned')),
  visibility TEXT NOT NULL CHECK (visibility IN ('draft', 'published')),
  data TEXT NOT NULL CHECK (json_valid(data)),
  revision INTEGER NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
