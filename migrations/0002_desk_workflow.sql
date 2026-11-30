-- Desk (Musaid) workflow: printed slips, replacement details, desk confirmation and close-out with actual dates.
-- SQLite can't change CHECK constraints in place, so the requests table is rebuilt.
PRAGMA defer_foreign_keys = true;

CREATE TABLE requests_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  type TEXT NOT NULL CHECK (type IN ('monthly','annual','sick','other')),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  reason TEXT,
  contact TEXT,
  -- signing: slip printed at the desk, signatures not yet collected (HR doesn't see it)
  -- pending: with HR for a decision; approved: leave is on (open); closed: back at work, actual dates recorded
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('signing','pending','approved','declined','cancelled','closed')),
  source TEXT NOT NULL DEFAULT 'form' CHECK (source IN ('form','admin','desk')),
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  decided_at TEXT,
  decision_note TEXT,
  department TEXT,
  position TEXT,
  replacement_name TEXT,
  replacement_position TEXT,
  replacement_start TEXT,
  replacement_end TEXT,
  desk_confirmed_at TEXT,
  actual_start TEXT,
  actual_return TEXT,
  closed_at TEXT,
  closing_note TEXT
);

INSERT INTO requests_new (id, ref, employee_id, type, start_date, end_date, reason, contact, status, source, submitted_at, decided_at, decision_note)
  SELECT id, ref, employee_id, type, start_date, end_date, reason, contact, status, source, submitted_at, decided_at, decision_note FROM requests;

DROP TABLE requests;
ALTER TABLE requests_new RENAME TO requests;
CREATE INDEX idx_requests_employee ON requests(employee_id);
CREATE INDEX idx_requests_status ON requests(status);
