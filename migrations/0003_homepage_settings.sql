CREATE TABLE IF NOT EXISTS homepage_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
