const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (d) => { const [y, m, x] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, x)).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); };
const fmtTime = (t) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
async function api(path, body, method) {
  const r = await fetch(path, body || method ? { method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) } : undefined);
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && me) { me = null; route(); }
  if (!r.ok) throw new Error(d.error || 'Something went wrong. Please try again.');
  return d;
}
let me = null, meta = null, voice = null, poll = null;
const NAV = [['dashboard', 'Dashboard'], ['voice', 'Voice assistant'], ['book', 'Book'], ['appointments', 'Appointments'], ['profile', 'Profile']];

async function boot() { try { me = (await api('/api/me')).user; } catch { me = null; } route(); }
addEventListener('hashchange', route);

async function route() {
  stopVoice(); clearInterval(poll);
  if (!me) return authView();
  meta = meta || await api('/api/doctors');
  const page = (location.hash.slice(2) || 'dashboard');
  const view = { dashboard, voice: voiceView, book: bookView, appointments: apptsView, profile: profileView }[page] || dashboard;
  $('#app').innerHTML = `<div class="layout"><nav class="side" aria-label="Main"><div class="brand">${esc(meta.clinic.name)}</div>
    ${NAV.map(([k, l]) => `<a href="#/${k}" ${k === page ? 'class="on" aria-current="page"' : ''}>${l}</a>`).join('')}
    <a href="#" class="out" id="logout">Log out</a></nav><main id="main"></main></div>`;
  $('#logout').onclick = async (e) => { e.preventDefault(); await api('/api/auth/logout'); me = null; meta = null; route(); };
  view($('#main'));
}

// ---- Login / signup ----
function authView(mode = 'login') {
  const su = mode === 'signup';
  $('#app').innerHTML = `<div class="auth"><form class="card" id="f"><h1>${su ? 'Create your account' : 'Welcome back'}</h1>
    <p class="muted">${su ? 'Book visits and talk to our assistant.' : 'Log in to your patient portal.'}</p>
    ${su ? '<label for="n">Full name</label><input id="n" autocomplete="name" required><label for="p">Mobile number</label><input id="p" inputmode="tel" autocomplete="tel" placeholder="10-digit number" required>' : ''}
    <label for="e">Email</label><input id="e" type="email" autocomplete="email" required>
    <label for="w">Password</label><input id="w" type="password" autocomplete="${su ? 'new-password' : 'current-password'}" minlength="${su ? 8 : 1}" required>
    <p id="er" class="err" role="alert"></p><div class="row"><button class="pri" style="width:100%">${su ? 'Sign up' : 'Log in'}</button></div>
    <p class="muted" style="margin-top:1rem">${su ? 'Already registered?' : 'New here?'} <a href="#" id="sw">${su ? 'Log in' : 'Create an account'}</a></p></form></div>`;
  $('#sw').onclick = (e) => { e.preventDefault(); authView(su ? 'login' : 'signup'); };
  $('#f').onsubmit = async (e) => {
    e.preventDefault();
    try {
      me = (await api(su ? '/api/auth/signup' : '/api/auth/login', { name: su ? $('#n').value : undefined, phone: su ? $('#p').value : undefined, email: $('#e').value, password: $('#w').value })).user;
      location.hash = '#/dashboard'; route();
    } catch (x) { $('#er').textContent = x.message; }
  };
}

// ---- Appointment cards ----
function apptCard(a, actions) {
  const label = { booked: a.group === 'completed' ? 'Completed' : 'Confirmed', pending: 'Needs a new time', cancelled: 'Cancelled' }[a.status];
  const cls = a.group === 'completed' ? 'completed' : a.status;
  return `<div class="card appt"><div><h3>${esc(a.doctor?.specialty || 'Appointment request')}</h3>
    <p class="muted">${a.doctor ? esc(a.doctor.name) : 'Our team will contact you'}${a.date && a.time ? ` · ${esc(fmtDate(a.date))}, ${esc(fmtTime(a.time))}` : ''}</p>
    ${a.reason && a.status === 'pending' ? `<p class="muted" style="font-size:.88rem">${esc(a.reason)}</p>` : ''}</div>
    <div class="row" style="margin:0;align-items:center"><span class="chip ${cls}">${label}</span>${actions ? `<button data-re="${a.id}">Reschedule</button><button class="danger" data-cx="${a.id}">Cancel</button>` : ''}</div></div>`;
}
function wireActions(root, items, refresh) {
  root.querySelectorAll('[data-re]').forEach((b) => b.onclick = () => rescheduleDialog(items.find((a) => a.id == b.dataset.re), refresh));
  root.querySelectorAll('[data-cx]').forEach((b) => b.onclick = async () => { if (!confirm('Cancel this appointment?')) return; try { await api(`/api/appointments/${b.dataset.cx}/cancel`); refresh(); } catch (x) { alert(x.message); } });
}

// ---- Dashboard ----
async function dashboard(el) {
  const { upcoming } = await api('/api/appointments'), next = upcoming[0];
  el.innerHTML = `<h1>Hello, ${esc(me.name.split(' ')[0])}</h1><p class="muted">How can we help you today?</p>
    <div class="hero">${next ? `<p class="muted">Next appointment</p><h2 style="margin:.2rem 0;font-size:1.4rem">${next.doctor ? esc(next.doctor.name) : 'Request received'}</h2>
      <p>${esc(next.doctor?.specialty || '')}${next.date ? ` · ${esc(fmtDate(next.date))}, ${esc(fmtTime(next.time))}` : ''}</p>` : '<h2 style="margin:0 0 .2rem">No upcoming appointments</h2><p class="muted">Book a visit in under a minute.</p>'}
      <button onclick="location.hash='#/${next ? 'appointments' : 'book'}'">${next ? 'View appointments' : 'Book now'}</button></div>
    <div class="grid"><a class="tile" href="#/voice">Talk to assistant<span>Ask questions or book by voice</span></a><a class="tile" href="#/book">Book appointment<span>Choose doctor, date and time</span></a>
      <a class="tile" href="#/appointments">My appointments<span>Upcoming and past visits</span></a><a class="tile" href="#/profile">My profile<span>Details and reminders</span></a></div>
    ${upcoming.length > 1 ? `<h2>Also coming up</h2><div class="list">${upcoming.slice(1, 4).map((a) => apptCard(a)).join('')}</div>` : ''}`;
}

// ---- Booking form (used for new booking and reschedule) ----
function bookingForm(el, { appt, onDone }) {
  const docs = meta.doctors;
  el.innerHTML = `<label for="d">Department</label><select id="d">${docs.map((d) => `<option value="${d.id}" ${appt?.doctor?.id === d.id ? 'selected' : ''}>${esc(d.specialty)} (${esc(d.name)})</option>`).join('')}</select>
    <label for="dt">Date</label><input id="dt" type="date" min="${meta.today}" value="${appt?.date && appt.date >= meta.today ? appt.date : ''}">
    <div id="sl" class="slots" aria-live="polite"></div><p id="er" class="err" role="alert"></p>
    <button class="pri" id="ok" disabled>${appt ? 'Move appointment' : 'Confirm booking'}</button>`;
  let pick = null; const err = (m) => { $('#er', el).textContent = m || ''; };
  const load = async () => {
    pick = null; $('#ok', el).disabled = true; err(''); if (!$('#dt', el).value) return;
    try { const { slots } = await api(`/api/slots?doctor=${$('#d', el).value}&date=${$('#dt', el).value}`);
      $('#sl', el).innerHTML = slots.length ? slots.map((t) => `<button data-t="${t}" aria-pressed="false">${fmtTime(t)}</button>`).join('') : '<span class="muted">No free slots that day. Try another date or department.</span>';
    } catch (x) { err(x.message); }
  };
  $('#d', el).onchange = load; $('#dt', el).onchange = load; if ($('#dt', el).value) load();
  $('#sl', el).onclick = (e) => { const b = e.target.closest('button'); if (!b) return; pick = b.dataset.t; el.querySelectorAll('#sl button').forEach((x) => x.setAttribute('aria-pressed', x === b)); $('#ok', el).disabled = false; };
  $('#ok', el).onclick = async () => {
    try { const body = { doctor_id: $('#d', el).value, date: $('#dt', el).value, time: pick };
      onDone((await api(appt ? `/api/appointments/${appt.id}/reschedule` : '/api/appointments', body)).appointment);
    } catch (x) { err(x.message); load(); }
  };
}
function bookView(el) {
  el.innerHTML = '<h1>Book an appointment</h1><p class="muted">Pick a department, date and an available time.</p><div class="card form" id="bf" style="margin-top:1rem"></div>';
  bookingForm($('#bf'), { onDone: (a) => { $('#bf').innerHTML = `<h2>You\u2019re booked</h2>${apptCard(a)}<div class="row"><button class="pri" onclick="location.hash='#/appointments'">View appointments</button></div>`; } });
}
function rescheduleDialog(a, refresh) {
  const d = $('#dlg'); d.innerHTML = '<h2>Reschedule</h2><div id="rf"></div><div class="row"><button id="close">Close</button></div>'; d.showModal();
  $('#close').onclick = () => d.close();
  bookingForm($('#rf'), { appt: a, onDone: () => { d.close(); refresh(); } });
}

// ---- Appointment history ----
async function apptsView(el, tab = 'upcoming') {
  const data = await api('/api/appointments'), items = data[tab];
  el.innerHTML = `<h1>Appointments</h1><div class="tabs" role="group" aria-label="Filter">${['upcoming', 'completed', 'cancelled'].map((t) => `<button data-tab="${t}" aria-pressed="${t === tab}">${t[0].toUpperCase() + t.slice(1)} (${data[t].length})</button>`).join('')}</div>
    <div class="list">${items.length ? items.map((a) => apptCard(a, tab === 'upcoming')).join('') : `<p class="muted">No ${tab} appointments.</p>`}</div>`;
  el.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => apptsView(el, b.dataset.tab));
  wireActions(el, items, () => apptsView(el, tab));
}

// ---- Voice assistant ----
function stopVoice() { if (voice) { try { voice.stop(); } catch {} voice = null; } }
function voiceView(el) {
  el.innerHTML = `<h1>Voice assistant</h1><p class="muted">Speak in English, Hindi or Marathi. Ask about doctors, timings and fees, or ask to book a visit.</p>
    <div class="card center" style="margin-top:1rem"><button class="orb" id="orb" aria-label="Start talking">Tap to talk</button><p id="st" class="muted" role="status" aria-live="polite"></p>
    <div class="row" style="justify-content:center"><button id="mu" disabled>Mute</button></div><div id="lg" class="log" aria-live="polite"></div></div><div id="res" style="margin-top:1rem"></div>
    <p class="muted" style="margin-top:1rem;font-size:.9rem">To change or cancel an appointment, use the Appointments page. In an emergency, call 112.</p>`;
  const { WebSession } = window.OmnidimensionClient || {}; let cur = null, muted = false;
  const st = (t, bad) => { $('#st').textContent = t; $('#st').className = bad ? 'err' : 'muted'; };
  const idle = () => { $('#orb').classList.remove('live'); $('#orb').textContent = 'Tap to talk'; $('#orb').setAttribute('aria-label', 'Start talking'); $('#mu').disabled = true; };
  $('#orb').onclick = async () => {
    if (voice) return voice.stop();
    if (!WebSession) return st('Voice library failed to load. Check your connection.', true);
    st('Connecting…'); $('#lg').textContent = ''; $('#res').innerHTML = ''; cur = null; muted = false; $('#mu').textContent = 'Mute';
    try {
      const d = await api('/api/voice/session'); const s = new WebSession(); voice = s;
      s.on('status', (x) => {
        if (x === 'active') { st('Listening. Go ahead and speak.'); $('#orb').classList.add('live'); $('#orb').textContent = 'End call'; $('#orb').setAttribute('aria-label', 'End call'); $('#mu').disabled = false; }
        else if (x && x.state === 'ended') { st(x.reason === 'insufficient_balance' ? 'The assistant is unavailable right now. Please use the booking page.' : 'Call ended.', x.reason === 'insufficient_balance'); idle(); voice = null; if (d.bookings) waitResult(d.sid); }
      });
      s.on('transcript', ({ role, text, final }) => {
        if (!cur || cur.role !== role) { const m = document.createElement('div'); m.className = 'msg ' + (role === 'agent' ? 'agent' : 'user'); $('#lg').appendChild(m); cur = { role, m }; }
        cur.m.textContent = text; cur.m.classList.toggle('interim', !final); if (final) cur = null; $('#lg').scrollTop = $('#lg').scrollHeight;
      });
      await s.start({ wsUrl: d.ws_url });
    } catch (x) { st(/permission|NotAllowed/i.test(x.name + x.message) ? 'Microphone access is blocked. Allow it in your browser settings.' : x.message, true); idle(); voice = null; }
  };
  $('#mu').onclick = () => { if (!voice) return; muted = !muted; voice.mute(muted); $('#mu').textContent = muted ? 'Unmute' : 'Mute'; };
  function waitResult(sid) {
    let n = 0; $('#res').innerHTML = '<p class="muted">Checking for a booking from this call…</p>';
    poll = setInterval(async () => {
      try { const r = await api('/api/voice/result/' + sid);
        if (r.state === 'booking') { clearInterval(poll); $('#res').innerHTML = `<h2>Booking from your call</h2>${apptCard(r.appointment)}`; }
        else if (r.state === 'no_booking') { clearInterval(poll); $('#res').innerHTML = ''; } } catch {}
      if (++n > 30) { clearInterval(poll); $('#res').innerHTML = '<p class="muted">No booking was saved from this call. You can book on the Book page.</p>'; }
    }, 3000);
  }
}

// ---- Profile ----
function profileView(el) {
  el.innerHTML = `<h1>Profile</h1><form class="card form" id="pf" style="margin-top:1rem"><label for="n">Full name</label><input id="n" value="${esc(me.name)}" required>
    <label for="e">Email</label><input id="e" type="email" value="${esc(me.email)}" required><label for="p">Mobile number</label><input id="p" inputmode="tel" value="${esc(me.phone)}" required>
    <label style="display:flex;gap:.6rem;align-items:center"><input type="checkbox" id="r" style="width:auto" ${me.email_reminders ? 'checked' : ''}> Email me appointment reminders</label>
    <p class="muted" style="font-size:.88rem">Reminders are sent 24 hours and 2 hours before a visit.</p><p id="m" role="status"></p><div class="row"><button class="pri">Save changes</button></div></form>`;
  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    try { me = (await api('/api/me', { name: $('#n').value, email: $('#e').value, phone: $('#p').value, email_reminders: $('#r').checked }, 'PATCH')).user; $('#m').textContent = 'Saved.'; $('#m').className = 'muted'; }
    catch (x) { $('#m').textContent = x.message; $('#m').className = 'err'; }
  };
}
boot();
