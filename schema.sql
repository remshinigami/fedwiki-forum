-- Fedwiki Forum - Cloudflare D1 (SQLite) schema

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  password      TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL DEFAULT '',
  role          TEXT NOT NULL DEFAULT 'member',
  pfp           TEXT DEFAULT NULL,
  banner        TEXT DEFAULT NULL,
  bio           TEXT NOT NULL DEFAULT '',
  banned        INTEGER NOT NULL DEFAULT 0,
  ip_address    TEXT NOT NULL DEFAULT 'unknown',
  token         TEXT UNIQUE,
  points        INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_users_username ON users (lower(username));
CREATE INDEX IF NOT EXISTS idx_users_token ON users (token);

CREATE TABLE IF NOT EXISTS pastes (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  title         TEXT NOT NULL,
  content       TEXT NOT NULL,
  author        TEXT NOT NULL,
  views         INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,
  is_private    INTEGER NOT NULL DEFAULT 0,
  is_encrypted  INTEGER NOT NULL DEFAULT 0,
  one_time      INTEGER NOT NULL DEFAULT 0,
  consumed      INTEGER NOT NULL DEFAULT 0,
  pinned        INTEGER NOT NULL DEFAULT 0,
  pin_until     INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_pastes_author ON pastes (author);
CREATE INDEX IF NOT EXISTS idx_pastes_created ON pastes (created_at);

CREATE TABLE IF NOT EXISTS comments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  paste_id   INTEGER NOT NULL,
  author     TEXT NOT NULL,
  content    TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_comments_paste ON comments (paste_id);
CREATE INDEX IF NOT EXISTS idx_comments_author ON comments (author);

-- quota ledgers
CREATE TABLE IF NOT EXISTS deletions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  username   TEXT NOT NULL,
  paste_id   INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS name_changes (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  username   TEXT NOT NULL,
  old_name   TEXT NOT NULL DEFAULT '',
  new_name   TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS self_pins (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  username   TEXT NOT NULL,
  paste_id   INTEGER NOT NULL,
  day        TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token      TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL DEFAULT 0
);

-- ad slots: 4 positions (left1, left2, right1, right2)
CREATE TABLE IF NOT EXISTS ad_slots (
  position   TEXT PRIMARY KEY,
  image_data TEXT,        -- media:<id> or empty
  link_url   TEXT,        -- destination URL
  updated_at INTEGER NOT NULL DEFAULT 0
);

-- uploaded profile images / banners, chunked to stay under D1 row limits
CREATE TABLE IF NOT EXISTS media (
  id         TEXT PRIMARY KEY,
  username   TEXT NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'pfp',
  mime       TEXT NOT NULL DEFAULT 'image/gif',
  size       INTEGER NOT NULL DEFAULT 0,
  chunks     INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS media_chunks (
  media_id TEXT NOT NULL,
  seq      INTEGER NOT NULL,
  data     TEXT NOT NULL,
  PRIMARY KEY (media_id, seq)
);

-- global live chat: messages wipe every 2 hours (UTC block)
CREATE TABLE IF NOT EXISTS chat_messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL,
  username   TEXT NOT NULL,
  role       TEXT NOT NULL DEFAULT 'member',
  message    TEXT NOT NULL,
  timestamp  INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_timestamp ON chat_messages (timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_chat_messages_username ON chat_messages (username);

-- forum: categories are fixed (gaming, breach, stealer)
CREATE TABLE IF NOT EXISTS forum_posts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  author      TEXT NOT NULL,
  category    TEXT NOT NULL,     -- 'gaming', 'breach', 'stealer'
  title       TEXT NOT NULL,
  description TEXT NOT NULL,
  link        TEXT NOT NULL,     -- hidden until user comments (or author/admin)
  created_at  INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_forum_posts_category ON forum_posts (category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_forum_posts_author ON forum_posts (author);

CREATE TABLE IF NOT EXISTS forum_comments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id    INTEGER NOT NULL,
  author     TEXT NOT NULL,
  content    TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_forum_comments_post ON forum_comments (post_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_forum_comments_author ON forum_comments (author);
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
