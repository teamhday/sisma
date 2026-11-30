CREATE TABLE IF NOT EXISTS cms_cover_images (
  id TEXT PRIMARY KEY,
  content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  data_base64 TEXT NOT NULL,
  byte_length INTEGER NOT NULL CHECK (byte_length BETWEEN 1 AND 512000)
);

CREATE INDEX IF NOT EXISTS articles_cover_status_idx ON articles(cover_image, status);
