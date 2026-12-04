// SQLite database inside the app (clinic.db).
const Database = require('better-sqlite3');
const db = new Database(process.env.DB_FILE || 'clinic.db');
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, phone TEXT, password_hash TEXT NOT NULL,
  email_reminders INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS auth(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS voice_sessions(id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'waiting',
  appointment_id INTEGER, lead_rating TEXT, language TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS appointments(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, doctor_id TEXT, date TEXT, time TEXT,
  status TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'web', reason TEXT, rem24 INTEGER NOT NULL DEFAULT 0, rem2 INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);
-- The database itself refuses two booked appointments for the same doctor and time.
CREATE UNIQUE INDEX IF NOT EXISTS one_per_slot ON appointments(doctor_id,date,time) WHERE status='booked';
CREATE INDEX IF NOT EXISTS appt_user ON appointments(user_id);
`);
db.takenTimes = (doctor, date) => new Set(db.prepare("SELECT time FROM appointments WHERE doctor_id=? AND date=? AND status='booked'").all(doctor, date).map((r) => r.time));
module.exports = db;
