-- Fedwiki Forum: follows + services marketplace (reviews, comments, orders)
-- Idempotent: safe to run repeatedly, local and remote.

CREATE TABLE IF NOT EXISTS follows (
  follower   TEXT NOT NULL,
  following  TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (follower, following)
);

CREATE INDEX IF NOT EXISTS idx_follows_following ON follows (following);
CREATE INDEX IF NOT EXISTS idx_follows_follower ON follows (follower);

CREATE TABLE IF NOT EXISTS services (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  seller         TEXT NOT NULL,
  title          TEXT NOT NULL,
  description    TEXT NOT NULL DEFAULT '',
  price_cents    INTEGER NOT NULL DEFAULT 0,
  price_currency TEXT NOT NULL DEFAULT 'EUR',
  image          TEXT NOT NULL DEFAULT '',
  status         TEXT NOT NULL DEFAULT 'active',  -- active | hidden
  created_at     INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_services_status ON services (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_services_seller ON services (seller);

CREATE TABLE IF NOT EXISTS service_reviews (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  service_id INTEGER NOT NULL,
  author     TEXT NOT NULL,
  rating     INTEGER NOT NULL,  -- 1..5 stars
  body       TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT 0,
  UNIQUE (service_id, author)
);

CREATE INDEX IF NOT EXISTS idx_service_reviews_service ON service_reviews (service_id, created_at DESC);

CREATE TABLE IF NOT EXISTS service_comments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  service_id INTEGER NOT NULL,
  author     TEXT NOT NULL,
  body       TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_service_comments_service ON service_comments (service_id, created_at ASC);

CREATE TABLE IF NOT EXISTS orders (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  service_id        INTEGER NOT NULL,
  buyer             TEXT NOT NULL,
  seller            TEXT NOT NULL,
  amount_cents      INTEGER NOT NULL DEFAULT 0,
  currency          TEXT NOT NULL DEFAULT 'EUR',
  status            TEXT NOT NULL DEFAULT 'pending',  -- pending | paid | failed
  stripe_session_id TEXT NOT NULL DEFAULT '',
  created_at        INTEGER NOT NULL DEFAULT 0,
  paid_at           INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_orders_stripe_session ON orders (stripe_session_id);
CREATE INDEX IF NOT EXISTS idx_orders_seller ON orders (seller);
CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders (buyer);
