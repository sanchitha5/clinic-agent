// Turns the variables extracted after a call into a booking decision (pure, testable).
const { matchDoctor, normDate, normTime, slotsFor } = require('./schedule');
const toBool = (v) => v === true || /^(true|yes|y|1)$/i.test(String(v || '').trim());
const rate = (v) => (/^(hot|warm|cold)$/i.test(String(v || '').trim()) ? String(v).trim().toLowerCase() : null);

function decide(vars, isTaken, now) {
  vars = vars || {};
  const lead = { lead_rating: rate(vars.lead_rating), language: String(vars.language || '').slice(0, 20) || null };
  if (!toBool(vars.booking_requested)) return { kind: 'no_booking', ...lead };
  const doc = matchDoctor(vars.doctor_or_service);
  const date = normDate(vars.appointment_date), time = normTime(vars.appointment_time);
  const phone = String(vars.patient_phone || '').replace(/\D/g, '').slice(-10);
  const b = { ...lead, patient_name: String(vars.patient_name || '').trim().slice(0, 80) || 'Patient', phone: phone.length === 10 ? phone : null, doctor_id: doc ? doc.id : null, date, time };
  const pending = (reason) => ({ kind: 'pending', reason, ...b });
  if (!b.phone) return pending('We could not capture a valid phone number, so our team will call to confirm.');
  if (!doc) return pending('We could not tell which doctor you need. Our team will call to confirm.');
  if (!date || !time) return pending('We did not catch a date and time. Please choose a new slot below.');
  if (!slotsFor(doc, date, now).includes(time)) return pending(`${doc.name} is not available at that time. Please choose a new slot below.`);
  if (isTaken(doc.id, date, time)) return pending('That slot is already booked. Please choose a new slot below.');
  return { kind: 'confirmed', ...b };
}
module.exports = { decide };
