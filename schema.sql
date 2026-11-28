CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  event_date TEXT,
  venue TEXT,
  description TEXT,
  image_data TEXT,
  prices_json TEXT,
  is_active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_reference TEXT UNIQUE,
  customer_email TEXT,
  buyer_name TEXT,
  buyer_email TEXT,
  buyer_phone TEXT,
  buyer_country TEXT,
  event_id TEXT,
  event_title TEXT,
  tier_name TEXT,
  quantity INTEGER DEFAULT 1,
  total_usd REAL DEFAULT 0,
  currency TEXT,
  tx_hash TEXT,
  admin_notes TEXT,
  status TEXT DEFAULT 'PENDING_VERIFICATION',
  ticket_issued INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_code TEXT UNIQUE,
  qr_payload TEXT,
  order_reference TEXT,
  event_title TEXT,
  tier_name TEXT,
  customer_email TEXT,
  used INTEGER DEFAULT 0,
  used_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_email TEXT,
  action TEXT,
  target TEXT,
  details TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
