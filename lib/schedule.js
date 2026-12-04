// Clinic schedule + date/time helpers (pure, no dependencies). Edit DOCTORS to match your clinic.
const TZ = 'Asia/Kolkata';
const SLOT_MIN = 30;
const CLINIC = { name: 'Sunrise Family Clinic', address: 'Shop 12, Sunrise Plaza, Station Road, opposite the Central Bank' };
// days: 0=Sunday ... 6=Saturday. Specific specialities come first so keyword matching picks them before "general".
const DOCTORS = [
  { id: 'paediatric', specialty: 'Paediatrician', name: 'Dr. Rahul Kulkarni', days: [1, 3, 5], windows: [['17:00', '20:30']], words: /pa?ediatric|child|kid|baby|rahul|kulkarni/i },
  { id: 'gynaecology', specialty: 'Gynaecologist', name: 'Dr. Meera Joshi', days: [2, 4, 6], windows: [['09:00', '13:00']], words: /gyn|women|antenatal|pregnan|meera|joshi/i },
  { id: 'dental', specialty: 'Dental Surgeon', name: 'Dr. Sameer Patil', days: [1, 2, 3, 4, 5, 6], windows: [['10:00', '13:00']], words: /dent|teeth|tooth|sameer|patil/i },
  { id: 'general', specialty: 'General Physician', name: 'Dr. Anita Deshmukh', days: [1, 2, 3, 4, 5, 6], windows: [['09:00', '13:00'], ['17:00', '20:30']], words: /general|physician|family|anita|deshmukh|fever|check/i },
];
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const fmt = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const byId = (id) => DOCTORS.find((d) => d.id === id) || null;
const matchDoctor = (text) => DOCTORS.find((d) => d.words.test(String(text || ''))) || null;

function nowInClinic(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: +p.hour * 60 + +p.minute };
}
function normDate(s) {
  s = String(s || '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) { const n = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/); if (n) m = [0, n[3], n[2], n[1]]; }
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
function normTime(s) {
  const m = String(s || '').trim().toLowerCase().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/);
  if (!m) return null;
  let h = +m[1]; const mi = +(m[2] || 0);
  if (m[3] === 'pm' && h < 12) h += 12;
  if (m[3] === 'am' && h === 12) h = 0;
  return h > 23 || mi > 59 ? null : fmt(h * 60 + mi);
}
const weekday = (date) => { const [y, m, d] = date.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
function slotsFor(doc, date, now = nowInClinic()) {
  if (!doc.days.includes(weekday(date))) return [];
  const out = [];
  for (const [a, b] of doc.windows) {
    for (let t = toMin(a); t + SLOT_MIN <= toMin(b); t += SLOT_MIN) {
      if (date < now.date || (date === now.date && t <= now.minutes)) continue;
      out.push(fmt(t));
    }
  }
  return out;
}
module.exports = { TZ, CLINIC, DOCTORS, byId, matchDoctor, nowInClinic, normDate, normTime, slotsFor };
