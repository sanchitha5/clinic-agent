# Clinic patient portal

Login/signup, dashboard, your OmniDimension voice agent, appointment booking, history, email reminders and profile. Light blue, minimal UI.

## Run
Node 20.6+ (22 recommended).

    npm install
    npm test
    cp .env.example .env     # OMNIDIM_API_KEY, PUBLIC_BASE_URL, WEBHOOK_TOKEN, optional SMTP
    npm start                # http://localhost:3000

## How the parts connect
- **Accounts**: scrypt-hashed passwords, httpOnly cookie sessions, SQLite (`clinic.db`).
- **Booking page**: department, date and free slots from `lib/schedule.js`. The database refuses double bookings.
- **Voice assistant**: the page asks `/api/voice/session`; the server creates a one-time session for agent 290377 and the browser talks via the official SDK. After the call, OmniDimension posts the extracted booking details to `/api/webhook/omnidim`, which saves the appointment to the logged-in patient's account.
- **Reminders**: email 24 hours and 2 hours before, checked every 5 minutes while the server runs. Confirmations go out on booking, reschedule and cancel.

## Setup notes
- `PUBLIC_BASE_URL` must be a public https address (deployed site or an ngrok/cloudflared tunnel). OmniDimension rejects localhost, so without it voice bookings are not saved. Normal booking still works.
- SMTP is optional. Any provider works (Gmail app password, Brevo, Zoho).
- Edit doctors, days, hours and the clinic address in `lib/schedule.js` and keep them in sync with the agent's prompt.

## Not included
- SMS and WhatsApp reminders (need a paid SMS provider or approved WhatsApp templates).
- Reschedule or cancel by voice (the agent cannot see your database live during a call). Use the Appointments page.
- Password reset, email verification, and an admin or staff view. Add them before real patients use it, and review data-protection rules for health data.
