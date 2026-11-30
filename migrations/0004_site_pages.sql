CREATE TABLE IF NOT EXISTS site_pages (
  slug TEXT PRIMARY KEY,
  revision INTEGER NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
