const express = require('express'), path = require('path'), crypto = require('crypto');
const db = require('./db'), mail = require('./mailer');
const { CLINIC, DOCTORS, byId, nowInClinic, normDate, slotsFor } = require('./lib/schedule');
const { decide } = require('./lib/booking');

const { OMNIDIM_API_KEY: API_KEY, WEBHOOK_TOKEN: HOOK = '' } = process.env;
const AGENT_ID = Number(process.env.AGENT_ID || 290377), PORT = Number(process.env.PORT || 3000);
const BASE = (process.env.PUBLIC_BASE_URL || '').replace(/\/$/, '');
if (!API_KEY) { console.error('Missing OMNIDIM_API_KEY. Copy .env.example to .env.'); process.exit(1); }
if (BASE && HOOK.length < 16) { console.error('Set WEBHOOK_TOKEN to a random string of 16+ characters.'); process.exit(1); }
if (!BASE) console.warn('PUBLIC_BASE_URL not set: voice calls work, but voice bookings cannot be saved.');

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const safeEq = (a, b) => a.length === b.length && b.length > 0 && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hashPw = (pw) => { const s = crypto.randomBytes(16).toString('hex'); return `${s}:${crypto.scryptSync(pw, s, 64).toString('hex')}`; };
const checkPw = (pw, st) => { const [s, h] = st.split(':'); return safeEq(crypto.scryptSync(pw, s, 64).toString('hex'), h); };
function limiter(max, ms) { const h = new Map(); return (k) => { const n = Date.now(), r = (h.get(k) || []).filter((t) => n - t < ms); if (r.length >= max) { h.set(k, r); return false; } r.push(n); h.set(k, r); return true; }; }
const authLimit = limiter(20, 900_000), voiceLimit = limiter(Number(process.env.MAX_CALLS_PER_USER_PER_DAY || 5), 86_400_000);

function startSession(res, uid) {
  const t = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO auth VALUES(?,?,?)').run(sha(t), uid, Date.now() + 30 * 864e5);
  res.setHeader('Set-Cookie', `sid=${t}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${30 * 86400}${BASE.startsWith('https') ? '; Secure' : ''}`);
}
const cookie = (req, n) => (req.headers.cookie || '').split(';').map((s) => s.trim().split('=')).find(([k]) => k === n)?.[1];
function needUser(req, res, next) {
  const t = cookie(req, 'sid');
  const u = t && db.prepare('SELECT u.* FROM auth a JOIN users u ON u.id=a.user_id WHERE a.token=? AND a.expires>?').get(sha(t), Date.now());
  if (!u) return res.status(401).json({ error: 'Please log in.' });
  req.user = u; next();
}
const pubUser = (u) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone || '', email_reminders: !!u.email_reminders });
const clean = (v, n) => String(v ?? '').trim().slice(0, n);
const phone10 = (v) => String(v || '').replace(/\D/g, '').slice(-10);
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

// ---- Auth & profile ----
app.post('/api/auth/signup', (req, res) => {
  if (!authLimit(req.ip)) return res.status(429).json({ error: 'Too many attempts. Try again later.' });
  const name = clean(req.body.name, 80), email = clean(req.body.email, 120).toLowerCase(), phone = phone10(req.body.phone), pw = String(req.body.password || '');
  if (name.length < 2) return res.status(400).json({ error: 'Please enter your name.' });
  if (!EMAIL.test(email)) return res.status(400).json({ error: 'Please enter a valid email.' });
  if (phone.length !== 10) return res.status(400).json({ error: 'Enter a 10-digit mobile number.' });
  if (pw.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  try {
    const id = db.prepare('INSERT INTO users(name,email,phone,password_hash) VALUES(?,?,?,?)').run(name, email, phone, hashPw(pw)).lastInsertRowid;
    startSession(res, id); res.json({ user: pubUser(db.prepare('SELECT * FROM users WHERE id=?').get(id)) });
  } catch (e) { if (/UNIQUE/.test(e.message)) return res.status(409).json({ error: 'An account with this email already exists.' }); throw e; }
});
app.post('/api/auth/login', (req, res) => {
  if (!authLimit(req.ip)) return res.status(429).json({ error: 'Too many attempts. Try again later.' });
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(clean(req.body.email, 120).toLowerCase());
  if (!u || !checkPw(String(req.body.password || ''), u.password_hash)) return res.status(401).json({ error: 'Incorrect email or password.' });
  startSession(res, u.id); res.json({ user: pubUser(u) });
});
app.post('/api/auth/logout', (req, res) => { const t = cookie(req, 'sid'); if (t) db.prepare('DELETE FROM auth WHERE token=?').run(sha(t)); res.setHeader('Set-Cookie', 'sid=; Path=/; Max-Age=0'); res.json({ ok: true }); });
app.get('/api/me', needUser, (req, res) => res.json({ user: pubUser(req.user) }));
app.patch('/api/me', needUser, (req, res) => {
  const name = clean(req.body.name, 80), phone = phone10(req.body.phone), email = clean(req.body.email, 120).toLowerCase();
  if (name.length < 2 || phone.length !== 10 || !EMAIL.test(email)) return res.status(400).json({ error: 'Check your name, 10-digit phone and email.' });
  try { db.prepare('UPDATE users SET name=?,phone=?,email=?,email_reminders=? WHERE id=?').run(name, phone, email, req.body.email_reminders ? 1 : 0, req.user.id); }
  catch (e) { if (/UNIQUE/.test(e.message)) return res.status(409).json({ error: 'That email is already used by another account.' }); throw e; }
  res.json({ user: pubUser(db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id)) });
});

// ---- Doctors, slots, appointments ----
app.get('/api/doctors', needUser, (req, res) => res.json({ doctors: DOCTORS.map(({ id, specialty, name, days }) => ({ id, specialty, name, days })), clinic: CLINIC, today: nowInClinic().date }));
app.get('/api/slots', needUser, (req, res) => {
  const doc = byId(String(req.query.doctor || '')), date = normDate(req.query.date);
  if (!doc || !date) return res.status(400).json({ error: 'Choose a department and a date.' });
  const taken = db.takenTimes(doc.id, date);
  res.json({ slots: slotsFor(doc, date).filter((t) => !taken.has(t)) });
});
const hhmm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
function aview(a) {
  const d = byId(a.doctor_id), n = nowInClinic();
  const group = a.status === 'cancelled' ? 'cancelled' : (a.date && `${a.date} ${a.time}` <= `${n.date} ${hhmm(n.minutes)}` && a.status === 'booked') ? 'completed' : 'upcoming';
  return { id: a.id, status: a.status, group, source: a.source, reason: a.reason, date: a.date, time: a.time, doctor: d ? { id: d.id, name: d.name, specialty: d.specialty } : null };
}
app.get('/api/appointments', needUser, (req, res) => {
  const rows = db.prepare('SELECT * FROM appointments WHERE user_id=? ORDER BY date,time').all(req.user.id).map(aview);
  res.json({ upcoming: rows.filter((a) => a.group === 'upcoming'), completed: rows.filter((a) => a.group === 'completed').reverse(), cancelled: rows.filter((a) => a.group === 'cancelled').reverse() });
});
function mailAppt(u, kind, a) {
  const d = byId(a.doctor_id), T = { booked: 'Appointment confirmed', rescheduled: 'Appointment rescheduled', cancelled: 'Appointment cancelled', r24: 'Reminder: appointment tomorrow', r2: 'Reminder: appointment in 2 hours' }[kind];
  const body = [`Hello ${u.name},`, '', `${T}.`, '', ...(kind === 'cancelled' ? [] : [`Doctor: ${d.name} (${d.specialty})`, `Date: ${a.date}`, `Time: ${a.time}`]), '', CLINIC.name, CLINIC.address, '', 'Manage your appointments by logging in to the patient portal.'];
  return mail.send(u.email, `${CLINIC.name}: ${T}`, body.join('\n'));
}
function checkSlot(body) {
  const doc = byId(String(body.doctor_id || '')), date = normDate(body.date), time = String(body.time || '');
  return doc && date && slotsFor(doc, date).includes(time) ? { doc, date, time } : null;
}
app.post('/api/appointments', needUser, (req, res) => {
  const s = checkSlot(req.body); if (!s) return res.status(400).json({ error: 'That time is not available. Please pick another.' });
  try {
    const id = db.prepare("INSERT INTO appointments(user_id,doctor_id,date,time,status) VALUES(?,?,?,?,'booked')").run(req.user.id, s.doc.id, s.date, s.time).lastInsertRowid;
    const a = db.prepare('SELECT * FROM appointments WHERE id=?').get(id); mailAppt(req.user, 'booked', a); res.json({ appointment: aview(a) });
  } catch (e) { if (/UNIQUE/.test(e.message)) return res.status(409).json({ error: 'That slot was just taken. Please pick another.' }); throw e; }
});
const mine = (req, res) => { const a = db.prepare('SELECT * FROM appointments WHERE id=? AND user_id=?').get(+req.params.id, req.user.id); if (!a) res.status(404).json({ error: 'Appointment not found.' }); return a; };
app.post('/api/appointments/:id/reschedule', needUser, (req, res) => {
  const a = mine(req, res); if (!a) return;
  if (a.status === 'cancelled') return res.status(400).json({ error: 'This appointment was cancelled.' });
  const s = checkSlot(req.body); if (!s) return res.status(400).json({ error: 'That time is not available. Please pick another.' });
  try { db.prepare("UPDATE appointments SET doctor_id=?,date=?,time=?,status='booked',reason=NULL,rem24=0,rem2=0 WHERE id=?").run(s.doc.id, s.date, s.time, a.id); }
  catch (e) { if (/UNIQUE/.test(e.message)) return res.status(409).json({ error: 'That slot was just taken. Please pick another.' }); throw e; }
  const n = db.prepare('SELECT * FROM appointments WHERE id=?').get(a.id); mailAppt(req.user, 'rescheduled', n); res.json({ appointment: aview(n) });
});
app.post('/api/appointments/:id/cancel', needUser, (req, res) => {
  const a = mine(req, res); if (!a) return;
  db.prepare("UPDATE appointments SET status='cancelled' WHERE id=?").run(a.id);
  const n = db.prepare('SELECT * FROM appointments WHERE id=?').get(a.id); if (n.doctor_id) mailAppt(req.user, 'cancelled', n); res.json({ appointment: aview(n) });
});

// ---- Voice assistant (your existing OmniDimension agent) ----
const extractVars = () => [
  { key: 'booking_requested', prompt: 'true if the caller asked to book or request a clinic visit, otherwise false.' },
  { key: 'doctor_or_service', prompt: 'The doctor or speciality requested: General Physician, Paediatrician, Gynaecologist or Dental Surgeon.' },
  { key: 'appointment_date', prompt: `Requested visit date as YYYY-MM-DD. Today in India is ${nowInClinic().date}. Resolve words like tomorrow or next Monday from today.` },
  { key: 'appointment_time', prompt: 'Requested visit time in 24-hour HH:MM, for example 17:30.' },
  { key: 'lead_rating', prompt: 'hot if the caller wants a visit within a week, warm if within a month, cold if only exploring.' },
  { key: 'language', prompt: 'Main language of the caller: English, Hindi or Marathi.' },
];
app.post('/api/voice/session', needUser, async (req, res) => {
  if (!voiceLimit(req.user.id)) return res.status(429).json({ error: 'Daily voice limit reached. Please use the booking page or try tomorrow.' });
  const sid = crypto.randomUUID(), cv = { source: 'portal', patient_name: req.user.name };
  if (BASE) cv.__post_call_actions = { webhook: { enabled: true, url: `${BASE}/api/webhook/omnidim?sid=${sid}&token=${HOOK}`, include: ['summary', 'extracted_variables'], extracted_variables: extractVars() } };
  try {
    const r = await fetch('https://omnidim.io/api/v1/sessions/create', { method: 'POST', headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ agent_id: AGENT_ID, type: 'voice', custom_variables: cv }) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data.ws_url) { console.error('Create session failed:', r.status, data); return res.status(502).json({ error: r.status === 402 ? 'The assistant is unavailable right now. Please use the booking page.' : r.status === 429 ? 'The assistant is busy. Try again in a minute.' : 'Could not start the assistant. Please try again.' }); }
    const saving = (data.post_call_actions_applied || []).includes('webhook');
    db.prepare('INSERT INTO voice_sessions(id,user_id) VALUES(?,?)').run(sid, req.user.id);
    res.json({ ws_url: data.ws_url, sid, bookings: saving });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
});
app.post('/api/webhook/omnidim', (req, res) => {
  if (!safeEq(String(req.query.token || ''), HOOK)) return res.sendStatus(401);
  const s = db.prepare('SELECT * FROM voice_sessions WHERE id=?').get(String(req.query.sid || ''));
  if (!s) return res.sendStatus(404);
  if (s.state !== 'waiting') return res.sendStatus(200);
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(s.user_id);
  const vars = { ...(req.body?.call_report?.extracted_variables || {}), patient_name: u.name, patient_phone: u.phone };
  const d = decide(vars, (doc, date, time) => db.takenTimes(doc, date).has(time), nowInClinic());
  let id = null;
  try {
    db.transaction(() => {
      if (d.kind !== 'no_booking') {
        const ins = (st, why) => db.prepare('INSERT INTO appointments(user_id,doctor_id,date,time,status,source,reason) VALUES(?,?,?,?,?,?,?)').run(u.id, d.doctor_id, d.date, d.time, st, 'voice', why).lastInsertRowid;
        try { id = ins(d.kind === 'confirmed' ? 'booked' : 'pending', d.reason || null); }
        catch (e) { if (!/UNIQUE/.test(e.message)) throw e; id = ins('pending', 'That slot was just booked by someone else. Please choose a new time.'); }
      }
      db.prepare('UPDATE voice_sessions SET state=?,appointment_id=?,lead_rating=?,language=? WHERE id=?').run(id ? 'booking' : 'no_booking', id, d.lead_rating, d.language, s.id);
    })();
  } catch (e) { console.error('Saving voice booking failed:', e); return res.sendStatus(500); }
  res.sendStatus(200);
  const a = id && db.prepare('SELECT * FROM appointments WHERE id=?').get(id); if (a && a.status === 'booked') mailAppt(u, 'booked', a);
});
app.get('/api/voice/result/:sid', needUser, (req, res) => {
  const s = db.prepare('SELECT * FROM voice_sessions WHERE id=? AND user_id=?').get(req.params.sid, req.user.id);
  if (!s) return res.sendStatus(404);
  res.json({ state: s.state, appointment: s.appointment_id ? aview(db.prepare('SELECT * FROM appointments WHERE id=?').get(s.appointment_id)) : null });
});

// ---- Email reminders (24 hours and 2 hours before) ----
const epoch = (d, t) => { const [y, m, dd] = d.split('-').map(Number), [h, mi] = t.split(':').map(Number); return Date.UTC(y, m - 1, dd, h, mi) / 60000; };
async function sendReminders() {
  const n = nowInClinic(), now = epoch(n.date, '00:00') + n.minutes;
  const rows = db.prepare("SELECT a.*,u.name,u.email,u.email_reminders FROM appointments a JOIN users u ON u.id=a.user_id WHERE a.status='booked' AND a.rem2=0").all();
  for (const a of rows) {
    const diff = epoch(a.date, a.time) - now;
    if (diff <= 0) { db.prepare('UPDATE appointments SET rem24=1,rem2=1 WHERE id=?').run(a.id); continue; }
    const kind = diff <= 120 ? 'r2' : diff <= 1440 && !a.rem24 ? 'r24' : null; if (!kind) continue;
    db.prepare(kind === 'r2' ? 'UPDATE appointments SET rem24=1,rem2=1 WHERE id=?' : 'UPDATE appointments SET rem24=1 WHERE id=?').run(a.id);
    if (a.email_reminders) await mailAppt(a, kind, a);
  }
}
setInterval(() => sendReminders().catch((e) => console.error('Reminders failed:', e)), 5 * 60_000);

app.listen(PORT, () => console.log(`Clinic portal running on http://localhost:${PORT}`));
