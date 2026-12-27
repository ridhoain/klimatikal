-- D1 database klimatikal-errors. Apply with:
--   npx wrangler d1 execute klimatikal-errors --remote --file schema.sql
CREATE TABLE IF NOT EXISTS errors (
  day TEXT NOT NULL,          -- UTC date, YYYY-MM-DD
  fp TEXT NOT NULL,           -- fingerprint of kind, message, source, line
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  count INTEGER NOT NULL,
  kind TEXT NOT NULL,         -- error, rejection, boot, report
  message TEXT NOT NULL,
  source TEXT,
  line INTEGER,
  col INTEGER,
  stack TEXT,
  page TEXT,                  -- path only, no query or hash
  release TEXT,               -- map.js version stamp
  ua TEXT,                    -- user-agent, first 200 characters
  country TEXT,               -- Cloudflare country code
  PRIMARY KEY (day, fp)
);
