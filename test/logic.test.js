const assert = require('node:assert');
const S = require('../lib/schedule'); const { decide } = require('../lib/booking');
const now = { date: '2026-12-04', minutes: 9 * 60 }; // Friday 09:00
assert.strictEqual(S.normDate('2026-12-05'), '2026-12-05');
assert.strictEqual(S.normDate('05/12/2026'), '2026-12-05');
assert.strictEqual(S.normDate('2026-02-30'), null);
assert.strictEqual(S.normTime('5:30 pm'), '17:30');
assert.strictEqual(S.normTime('17.30'), '17:30');
assert.strictEqual(S.normTime('12 am'), '00:00');
assert.strictEqual(S.matchDoctor('child specialist').id, 'paediatric');
assert.strictEqual(S.matchDoctor('Dentist').id, 'dental');
assert.strictEqual(S.matchDoctor('fever').id, 'general');
const ped = S.byId('paediatric');
assert.deepStrictEqual(S.slotsFor(ped, '2026-12-05', now), []);           // Saturday: no paediatrician
assert.strictEqual(S.slotsFor(ped, '2026-12-07', now)[0], '17:00');        // Monday evening
assert.strictEqual(S.slotsFor(ped, '2026-12-07', now).at(-1), '20:00');    // last slot ends 20:30
assert.deepStrictEqual(S.slotsFor(ped, '2026-11-30', now), []);            // past
const v = { booking_requested: 'true', patient_name: 'Asha', patient_phone: '+91 98765 43210', doctor_or_service: 'paediatrician', appointment_date: '2026-12-07', appointment_time: '18:00', lead_rating: 'HOT' };
const free = () => false;
let d = decide(v, free, now); assert.strictEqual(d.kind, 'confirmed'); assert.strictEqual(d.phone, '9876543210'); assert.strictEqual(d.lead_rating, 'hot');
assert.strictEqual(decide(v, () => true, now).kind, 'pending');
assert.strictEqual(decide({ ...v, appointment_date: '2026-12-05' }, free, now).kind, 'pending');
assert.strictEqual(decide({ ...v, patient_phone: '123' }, free, now).kind, 'pending');
assert.strictEqual(decide({ ...v, doctor_or_service: 'unknown' }, free, now).kind, 'pending');
assert.strictEqual(decide({ booking_requested: 'false' }, free, now).kind, 'no_booking');
console.log('All logic tests passed');
