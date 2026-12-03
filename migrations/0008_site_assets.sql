CREATE TABLE IF NOT EXISTS site_assets (
  asset_key TEXT PRIMARY KEY,
  content_type TEXT NOT NULL,
  data BLOB NOT NULL,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
